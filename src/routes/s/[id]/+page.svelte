<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';

	type SessionItem = {
		id: string;
		kind: string;
		name: string;
		mime_type: string;
		size_bytes: number;
		locked: boolean;
		max_downloads: number | null;
		downloads_used: number;
		created_at: number;
		updated_at: number;
		preview_text: string | null;
	};
	type Session = {
		id: string; title: string; expires_at: number; rev: number; closed: boolean;
		has_password: boolean; viewers: number; items: SessionItem[];
	};

	const sessionId = $derived(String(page.params.id || ''));
	let session = $state<Session | null>(null);
	let errorMsg = $state('');
	let statusMsg = $state('');
	let loading = $state(true);
	let isOwner = $state(false);
	let ownerToken = $state('');
	let viewerToken = $state('');
	let needsPassword = $state(false);
	let passwordInput = $state('');
	let viewers = $state(0);
	let connected = $state(false);
	let es: EventSource | null = null;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

	// host compose
	let textValue = $state('');
	let fileValue = $state<File | null>(null);
	let itemPassword = $state('');
	let itemMaxDownloads = $state('');
	let uploading = $state(false);

	// per-item unlock/edit state
	let unlockedPasswords = $state<Record<string, string>>({});
	let unlockInputs = $state<Record<string, string>>({});
	let unlockErrors = $state<Record<string, string>>({});
	let editingItemId = $state<string | null>(null);
	let editText = $state('');
	let editName = $state('');
	let editPassword = $state('');
	let editMaxDownloads = $state('');
	let editClearPassword = $state(false);
	let busyItemId = $state<string | null>(null);
	let lightboxItem = $state<SessionItem | null>(null);
	function openLightbox(item: SessionItem) { lightboxItem = item; }
	function closeLightbox() { lightboxItem = null; }

	function itemHeaders(itemId: string, extra: Record<string,string> = {}) {
		const headers: Record<string,string> = { ...extra };
		if (ownerToken) headers['x-owner-token'] = ownerToken;
		if (viewerToken) headers['x-viewer-token'] = viewerToken;
		const pw = unlockedPasswords[itemId];
		if (pw) headers['x-item-password'] = pw;
		return headers;
	}

	async function unlockItem(item: SessionItem) {
		const pw = (unlockInputs[item.id] || '').trim();
		if (!pw) { unlockErrors = { ...unlockErrors, [item.id]: 'Password required' }; return; }
		busyItemId = item.id;
		unlockErrors = { ...unlockErrors, [item.id]: '' };
		try {
			const res = await fetch(contentUrl(item, false), { headers: itemHeaders(item.id, { 'x-item-password': pw }) });
			if (!res.ok) {
				const d = await res.json().catch(() => ({}));
				throw new Error(d?.message || `Unlock failed (${res.status})`);
			}
			// don't consume body except maybe small; but endpoint decrypts stream. For unlock check we can request consume=0.
			await res.arrayBuffer();
			unlockedPasswords = { ...unlockedPasswords, [item.id]: pw };
			persistUnlocked();
		} catch (e) {
			unlockErrors = { ...unlockErrors, [item.id]: e instanceof Error ? e.message : 'Unlock failed' };
		} finally {
			busyItemId = null;
		}
	}

	async function fetchItemBlob(item: SessionItem, download = false) {
		const params = new URLSearchParams();
		if (viewerToken) params.set('viewer_token', viewerToken);
		if (ownerToken) params.set('owner_token', ownerToken);
		if (download) params.set('download', '1');
		const url = `/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(item.id)}/content?${params.toString()}`;
		const headers: Record<string,string> = {};
		if (ownerToken) headers['x-owner-token'] = ownerToken;
		if (viewerToken) headers['x-viewer-token'] = viewerToken;
		const pw = unlockedPasswords[item.id];
		if (pw) headers['x-item-password'] = pw;
		const res = await fetch(url, { headers });
		if (!res.ok) {
			const d = await res.json().catch(() => ({}));
			throw new Error(d?.message || `Request failed (${res.status})`);
		}
		return await res.blob();
	}

	async function openItem(item: SessionItem, download = false) {
		errorMsg = '';
		try {
			const blob = await fetchItemBlob(item, download);
			const url = URL.createObjectURL(blob);
			if (download) {
				const a = document.createElement('a');
				a.href = url; a.download = item.name || 'download'; document.body.appendChild(a); a.click(); a.remove();
				setTimeout(() => URL.revokeObjectURL(url), 2000);
			} else {
				window.open(url, '_blank', 'noopener,noreferrer');
				setTimeout(() => URL.revokeObjectURL(url), 60_000);
			}
			// refresh session metadata/counts
			await fetchSessionMeta();
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Failed to open item';
		}
	}

	async function copyItemText(item: SessionItem) {
		errorMsg = '';
		try {
			const blob = await fetchItemBlob(item, false);
			const text = await blob.text();
			await navigator.clipboard.writeText(text);
			statusMsg = 'Copied';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Copy failed';
		}
	}

	async function fetchSessionMeta() {
		try {
			const qs = viewerToken ? `?viewer_token=${encodeURIComponent(viewerToken)}` : (ownerToken ? `?owner_token=${encodeURIComponent(ownerToken)}` : '');
			const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}${qs}`, { headers: ownerToken ? { 'x-owner-token': ownerToken } : (viewerToken ? { 'x-viewer-token': viewerToken } : {}) });
			const data = await res.json().catch(() => ({}));
			if (res.ok) { session = data as Session; viewers = session.viewers || viewers; }
		} catch {}
	}

	function startEdit(item: SessionItem) {
		editingItemId = item.id;
		editName = item.name;
		editText = item.preview_text || '';
		editPassword = '';
		editMaxDownloads = item.max_downloads ? String(item.max_downloads) : '';
		editClearPassword = false;
	}
	function cancelEdit() { editingItemId = null; editText=''; editName=''; editPassword=''; editMaxDownloads=''; editClearPassword=false; }
	async function saveEdit(item: SessionItem) {
		busyItemId = item.id; errorMsg='';
		try {
			const body: any = { name: editName };
			if (item.kind === 'text') body.text = editText;
			if (editClearPassword) body.clear_password = true;
			else if (editPassword.trim()) body.item_password = editPassword.trim();
			if (editMaxDownloads.trim()) body.max_downloads = Number(editMaxDownloads.trim());
			else body.clear_max_downloads = true;
			const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(item.id)}`, {
				method:'PATCH', headers: { 'content-type':'application/json', 'x-owner-token': ownerToken }, body: JSON.stringify(body)
			});
			const d = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(d?.message || 'Update failed');
			cancelEdit();
		} catch(e) { errorMsg = e instanceof Error ? e.message : 'Update failed'; }
		finally { busyItemId = null; }
	}

	async function onPaste(e: ClipboardEvent) {
		if (!isOwner || !session || session.closed) return;
		const items = e.clipboardData?.items;
		if (!items) return;
		for (const it of items) {
			if (it.type.startsWith('image/')) {
				const f = it.getAsFile();
				if (!f) continue;
				uploading = true; errorMsg='';
				try {
					const headers: Record<string,string> = { 'x-owner-token': ownerToken, 'x-filename': f.name || 'pasted-image.png', 'x-kind': 'image', 'content-type': f.type || 'image/png' };
					const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/items`, { method:'POST', headers, body: f });
					const d = await res.json().catch(()=>({}));
					if (!res.ok) throw new Error(d?.message || 'Paste image failed');
					statusMsg = 'Image pasted';
				} catch(err) { errorMsg = err instanceof Error ? err.message : 'Paste failed'; }
				finally { uploading = false; }
				e.preventDefault();
				return;
			}
		}
	}


	function fmtBytes(n: number) {
		if (n < 1024) return `${n} B`;
		if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
		return `${(n / (1024 * 1024)).toFixed(1)} MB`;
	}
	function expiresLabel(ms: number) { return new Date(ms).toLocaleString(); }

	function loadTokens() {
		if (typeof localStorage === 'undefined') return;
		ownerToken = localStorage.getItem(`kawaiibin:session:${sessionId}:owner`) || '';
		viewerToken = localStorage.getItem(`kawaiibin:session:${sessionId}:viewer`) || '';
		isOwner = !!ownerToken;
		try {
			const raw = sessionStorage.getItem(`kawaiibin:session:${sessionId}:itempw`) || '{}';
			unlockedPasswords = JSON.parse(raw);
		} catch { unlockedPasswords = {}; }
	}

	function persistUnlocked() {
		try { sessionStorage.setItem(`kawaiibin:session:${sessionId}:itempw`, JSON.stringify(unlockedPasswords)); } catch {}
	}

	function saveViewerToken(tok: string) {
		viewerToken = tok;
		try { localStorage.setItem(`kawaiibin:session:${sessionId}:viewer`, tok); } catch {}
	}

	async function api(path: string, init: RequestInit = {}) {
		const headers = new Headers(init.headers || {});
		if (ownerToken) headers.set('x-owner-token', ownerToken);
		if (viewerToken) headers.set('x-viewer-token', viewerToken);
		return fetch(path, { ...init, headers });
	}

	async function fetchSession() {
		errorMsg = ''; statusMsg = '';
		loading = true;
		try {
			const qs = viewerToken ? `?viewer_token=${encodeURIComponent(viewerToken)}` : (ownerToken ? `?owner_token=${encodeURIComponent(ownerToken)}` : '');
			const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}${qs}`, {
				headers: ownerToken ? { 'x-owner-token': ownerToken } : (viewerToken ? { 'x-viewer-token': viewerToken } : {})
			});
			const data = await res.json().catch(() => ({}));
			if (res.status === 401 || data?.status === 'protected') {
				needsPassword = true;
				session = null;
				return;
			}
			if (!res.ok) throw new Error(data?.message || `Failed (${res.status})`);
			session = data as Session;
			viewers = session.viewers || 0;
			needsPassword = false;
			connectSse();
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Failed to load session';
		} finally {
			loading = false;
		}
	}

	async function submitPassword() {
		errorMsg = '';
		const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/auth`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ password: passwordInput })
		});
		const data = await res.json().catch(() => ({}));
		if (!res.ok) { errorMsg = data?.message || 'Wrong password'; return; }
		saveViewerToken(String(data.viewer_token || ''));
		passwordInput = '';
		await fetchSession();
	}

	function connectSse() {
		if (es) { es.close(); es = null; }
		const params = new URLSearchParams();
		if (ownerToken) params.set('owner_token', ownerToken);
		else if (viewerToken) params.set('viewer_token', viewerToken);
		const url = `/api/sessions/${encodeURIComponent(sessionId)}/events?${params.toString()}`;
		es = new EventSource(url);
		es.onopen = () => { connected = true; };
		es.onerror = () => {
			connected = false;
			if (es) { es.close(); es = null; }
			if (reconnectTimer) clearTimeout(reconnectTimer);
			reconnectTimer = setTimeout(() => { if (!session?.closed) connectSse(); }, 1500);
		};
		es.addEventListener('snapshot', (ev: MessageEvent) => {
			try { const d = JSON.parse(ev.data); if (session) { session.rev = d.rev; session.expires_at = d.expires_at; session.closed = !!d.closed; } } catch {}
		});
		es.addEventListener('item.added', (ev: MessageEvent) => {
			try {
				const item = JSON.parse(ev.data) as SessionItem;
				if (!session) return;
				const idx = session.items.findIndex((i) => i.id === item.id);
				if (idx >= 0) session.items[idx] = item; else session.items = [...session.items, item];
			} catch {}
		});
		es.addEventListener('item.updated', (ev: MessageEvent) => {
			try {
				const item = JSON.parse(ev.data) as SessionItem;
				if (!session) return;
				session.items = session.items.map((i) => (i.id === item.id ? item : i));
			} catch {}
		});
		es.addEventListener('item.removed', (ev: MessageEvent) => {
			try {
				const d = JSON.parse(ev.data);
				if (session) session.items = session.items.filter((i) => i.id !== d.item_id);
				if (d?.reason === 'exhausted') statusMsg = 'An item reached its download limit and was removed.';
			} catch {}
		});
		es.addEventListener('session.closed', () => { if (session) session.closed = true; connected = false; statusMsg = 'Session closed.'; });
		es.addEventListener('viewers.count', (ev: MessageEvent) => { try { viewers = JSON.parse(ev.data).count ?? viewers; } catch {} });
	}

	async function addText() {
		if (!textValue.trim()) return;
		uploading = true; errorMsg = '';
		try {
			const headers: Record<string,string> = { 'content-type': 'application/json', 'x-owner-token': ownerToken, 'x-kind': 'text' };
			if (itemPassword.trim()) headers['x-item-password'] = itemPassword.trim();
			if (itemMaxDownloads.trim()) headers['x-max-downloads'] = itemMaxDownloads.trim();
			const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/items`, { method:'POST', headers, body: JSON.stringify({ text: textValue, name: 'text snippet', kind:'text' }) });
			const data = await res.json().catch(()=>({}));
			if (!res.ok) throw new Error(data?.message || 'Failed to add text');
			textValue = ''; itemPassword=''; itemMaxDownloads='';
		} catch(e) { errorMsg = e instanceof Error ? e.message : 'Upload failed'; }
		finally { uploading = false; }
	}

	async function addFile() {
		if (!fileValue) return;
		uploading = true; errorMsg = '';
		try {
			const headers: Record<string,string> = { 'x-owner-token': ownerToken, 'x-filename': fileValue.name, 'x-kind': fileValue.type.startsWith('image/') ? 'image' : (fileValue.type.startsWith('text/') ? 'text' : 'file') };
			if (fileValue.type) headers['content-type'] = fileValue.type;
			if (itemPassword.trim()) headers['x-item-password'] = itemPassword.trim();
			if (itemMaxDownloads.trim()) headers['x-max-downloads'] = itemMaxDownloads.trim();
			const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/items`, { method:'POST', headers, body: fileValue });
			const data = await res.json().catch(()=>({}));
			if (!res.ok) throw new Error(data?.message || 'Failed to add file');
			fileValue = null; itemPassword=''; itemMaxDownloads='';
			const inp = document.getElementById('sess-file') as HTMLInputElement | null; if (inp) inp.value='';
		} catch(e) { errorMsg = e instanceof Error ? e.message : 'Upload failed'; }
		finally { uploading = false; }
	}

	async function deleteItem(itemId: string) {
		if (!confirm('Delete this item?')) return;
		const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(itemId)}`, { method:'DELETE', headers: { 'x-owner-token': ownerToken }});
		if (!res.ok) { const d = await res.json().catch(()=>({})); errorMsg = d?.message || 'Delete failed'; }
	}

	async function closeSession() {
		if (!confirm('Close session for everyone?')) return;
		await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, { method:'DELETE', headers: { 'x-owner-token': ownerToken } });
	}

	function contentUrl(item: SessionItem, download = false) {
		const params = new URLSearchParams();
		if (viewerToken) params.set('viewer_token', viewerToken);
		if (ownerToken) params.set('owner_token', ownerToken);
		if (download) params.set('download', '1');
		return `/api/sessions/${encodeURIComponent(sessionId)}/items/${encodeURIComponent(item.id)}/content?${params.toString()}`;
	}

	onMount(() => { loadTokens(); fetchSession(); });
	onDestroy(() => { if (es) es.close(); if (reconnectTimer) clearTimeout(reconnectTimer); });
</script>

<svelte:head><title>{session?.title || 'Live session'} · kawaiibin</title></svelte:head>
<svelte:window onpaste={onPaste} onkeydown={(e)=>{ if(e.key==='Escape') closeLightbox(); }} />

<main class="page">
	<header class="top">
		<a class="brand" href="/">kawaiibin <span class="muted">/ live session</span></a>
		<div class="top-meta">
			<span class="pill">{connected ? 'live' : 'offline'}</span>
			<span class="pill">{viewers} watching</span>
			{#if isOwner}<span class="pill owner">host</span>{/if}
		</div>
	</header>

	{#if loading}
		<section class="panel"><p class="muted">Loading session…</p></section>
	{:else if needsPassword}
		<section class="panel">
			<h1 class="title">Protected session</h1>
			<p class="muted">Enter the session password to view.</p>
			<div class="row">
				<input class="input" type="password" bind:value={passwordInput} placeholder="session password" />
				<button class="btn primary" onclick={submitPassword}>Unlock</button>
			</div>
			{#if errorMsg}<p class="error">{errorMsg}</p>{/if}
		</section>
	{:else if errorMsg && !session}
		<section class="panel"><p class="error">{errorMsg}</p></section>
	{:else if session}
		<section class="panel">
			<div class="session-head">
				<div>
					<p class="eyebrow">live sharing session</p>
					<h1 class="title">{session.title}</h1>
					<p class="muted small">ID {session.id} · expires {expiresLabel(session.expires_at)} · {session.items.length} items</p>
				</div>
				<div class="actions">
					<button class="btn" onclick={() => { navigator.clipboard?.writeText(location.href); statusMsg='Link copied'; }}>Copy link</button>
					{#if isOwner}
						<button class="btn danger" onclick={closeSession}>Close session</button>
					{/if}
				</div>
			</div>
			{#if session.closed}<p class="warn">This session is closed. Existing items may no longer be available.</p>{/if}
			{#if statusMsg}<p class="ok">{statusMsg}</p>{/if}
			{#if errorMsg}<p class="error">{errorMsg}</p>{/if}
		</section>

		{#if isOwner && !session.closed}
			<section class="panel">
				<h2 class="section-title">Add item</h2>
				<div class="grid2">
					<div>
						<label class="label" for="sess-text">Text / snippet</label>
						<textarea id="sess-text" class="textarea" bind:value={textValue} placeholder="Paste text to share live..."></textarea>
						<button class="btn primary" disabled={uploading || !textValue.trim()} onclick={addText}>{uploading ? '...' : 'Share text'}</button>
					</div>
					<div>
						<label class="label" for="sess-file">File / image / audio</label>
						<input id="sess-file" class="input" type="file" onchange={(e)=>{ fileValue = (e.currentTarget as HTMLInputElement).files?.[0] || null; }} />
						<div class="row2">
							<input class="input" type="password" bind:value={itemPassword} placeholder="item password (optional)" />
							<input class="input" type="number" min="1" bind:value={itemMaxDownloads} placeholder="max downloads" />
						</div>
						<button class="btn" disabled={uploading || !fileValue} onclick={addFile}>{uploading ? '...' : 'Share file'}</button>
					</div>
				</div>
				<p class="muted small">Real-time: viewers see new/updated/deleted items via SSE. Limits reuse server max file size.</p>
			</section>
		{/if}

		<section class="panel">
			<h2 class="section-title">Shared items</h2>
			{#if session.items.length === 0}
				<p class="muted">No items yet. {isOwner ? 'Add text or a file above.' : 'Waiting for host...'}</p>
			{:else}
				<div class="items">
					{#each session.items as item (item.id)}
						<article class="item">
							<div class="item-head">
								<div>
									<strong>{item.name}</strong>
									<div class="muted small">{item.kind} · {item.mime_type} · {fmtBytes(item.size_bytes)} · downloads {item.downloads_used}{item.max_downloads ? `/${item.max_downloads}` : ''}{item.locked ? ' · locked' : ''}{item.max_downloads && item.downloads_used >= item.max_downloads ? ' · exhausted' : ''}</div>
								</div>
								<div class="item-actions">
									<button class="btn small" onclick={() => openItem(item, false)}>Open</button>
									<button class="btn small" onclick={() => openItem(item, true)}>Download</button>
									{#if item.kind === 'text' && (!item.locked || unlockedPasswords[item.id])}<button class="btn small" onclick={() => copyItemText(item)}>Copy</button>{/if}
									{#if isOwner && item.kind === 'text'}<button class="btn small" onclick={() => startEdit(item)}>Edit</button>{/if}
									{#if isOwner}<button class="btn small danger" onclick={() => deleteItem(item.id)}>Delete</button>{/if}
								</div>
							</div>

							{#if item.locked && !unlockedPasswords[item.id]}
								<div class="unlock-row">
									<span class="muted small">🔒 Protected item</span>
									<input class="input unlock-input" type="password" placeholder="item password" value={unlockInputs[item.id] || ''} oninput={(e)=>{ unlockInputs = { ...unlockInputs, [item.id]: (e.currentTarget as HTMLInputElement).value }; }} />
									<button class="btn small" disabled={busyItemId===item.id} onclick={() => unlockItem(item)}>{busyItemId===item.id ? '...' : 'Unlock'}</button>
									{#if unlockErrors[item.id]}<span class="error small">{unlockErrors[item.id]}</span>{/if}
								</div>
							{:else if editingItemId === item.id}
								<div class="edit-box">
									<input class="input" bind:value={editName} placeholder="name" />
									<textarea class="textarea" bind:value={editText}></textarea>
									<div class="row2">
										<input class="input" type="password" bind:value={editPassword} placeholder="new item password (blank=keep/none on create)" />
										<input class="input" type="number" min="1" bind:value={editMaxDownloads} placeholder="max downloads" />
									</div>
									<label class="muted small"><input type="checkbox" bind:checked={editClearPassword} /> clear password</label>
									<div class="actions"><button class="btn primary small" disabled={busyItemId===item.id} onclick={() => saveEdit(item)}>Save</button><button class="btn small" onclick={cancelEdit}>Cancel</button></div>
								</div>
							{:else if item.preview_text}
								<pre class="preview">{item.preview_text}</pre>
							{:else if item.kind === 'image' && !item.locked}
								<button class="img-btn" onclick={() => openLightbox(item)}><img class="media" src={contentUrl(item, false)} alt={item.name} loading="lazy" /></button>
							{:else if item.mime_type.startsWith('audio/') && !item.locked}
								<audio class="media" controls src={contentUrl(item, false)} preload="metadata"></audio>
							{:else if item.mime_type.startsWith('video/') && !item.locked}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video class="media" controls src={contentUrl(item, false)} preload="metadata"></video>
							{:else if item.locked && unlockedPasswords[item.id]}
								<p class="muted small">Unlocked. Use Open/Download/Copy (password is sent via header, not URL).</p>
							{/if}
						</article>
					{/each}
				</div>
			{/if}
		</section>
	{/if}
	{#if lightboxItem}
		<div class="lightbox" role="dialog" aria-modal="true">
			<button class="lightbox-bg" onclick={closeLightbox} aria-label="Close"></button>
			<div class="lightbox-inner">
				<div class="lightbox-bar"><span class="muted small">{lightboxItem.name}</span><button class="btn small" onclick={closeLightbox}>Close</button></div>
				<img class="lightbox-img" src={contentUrl(lightboxItem, false)} alt={lightboxItem.name} />
			</div>
		</div>
	{/if}
</main>

<style>
	:global(body){margin:0;background:#0f1115;color:#e8e4dc;font-family:"IBM Plex Mono",monospace;}
	.page{max-width:1100px;margin:0 auto;padding:20px;display:flex;flex-direction:column;gap:14px;}
	.top{display:flex;justify-content:space-between;gap:12px;align-items:center;border:1px solid #3a3f47;padding:12px 14px;background:#15181d;}
	.brand{color:#f4f1ea;text-decoration:none;font-family:VT323,monospace;font-size:28px;}
	.muted{color:#a8a39a}.small{font-size:12px}
	.top-meta{display:flex;gap:8px;flex-wrap:wrap}
	.pill{border:1px solid #444;padding:4px 8px;font-size:12px;color:#d8d3c8;background:#111318}
	.pill.owner{border-color:#7ea36a;color:#bde3a8}
	.panel{border:1px solid #3a3f47;background:#15181d;padding:14px;}
	.eyebrow{margin:0 0 6px;color:#a8a39a;font-size:12px;text-transform:uppercase;letter-spacing:.08em}
	.title{margin:0;font-family:VT323,monospace;font-size:40px;line-height:.95}
	.section-title{margin:0 0 10px;font-family:VT323,monospace;font-size:28px}
	.session-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}
	.actions,.item-actions,.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
	.grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
	.label{display:block;margin:0 0 6px;color:#cfc9be;font-size:12px}
	.input,.textarea{width:100%;box-sizing:border-box;background:#0f1115;color:#f0ece3;border:1px solid #4a4f58;padding:10px;font:inherit}
	.textarea{min-height:140px;resize:vertical;margin-bottom:8px}
	.row2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}
	.btn{background:#1d2128;color:#f0ece3;border:1px solid #5a5f68;padding:8px 10px;font:inherit;cursor:pointer;text-decoration:none;display:inline-block}
	.btn:hover{background:#262b33}.btn.primary{background:#2a3327;border-color:#7ea36a}.btn.danger{border-color:#8f5d5d;color:#f2caca}
	.btn.small{padding:5px 8px;font-size:12px}
	.btn:disabled{opacity:.5;cursor:default}
	.items{display:flex;flex-direction:column;gap:10px}
	.item{border:1px solid #343941;padding:10px;background:#11141a}
	.item-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap}
	.preview{margin:10px 0 0;white-space:pre-wrap;background:#0b0d11;border:1px solid #2d323a;padding:10px;max-height:260px;overflow:auto}
	.media{display:block;margin-top:10px;max-width:100%;max-height:420px;border:1px solid #2d323a;background:#0b0d11}
	.error{color:#ffb0b0}.ok{color:#bde3a8}.warn{color:#ffd38a}
	.unlock-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
	.unlock-input{max-width:220px}
	.edit-box{display:flex;flex-direction:column;gap:8px;margin-top:10px}
	.img-btn{padding:0;border:0;background:none;cursor:zoom-in;display:block;margin-top:10px}
	.lightbox{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center}
	.lightbox-bg{position:absolute;inset:0;background:rgba(0,0,0,.75);border:0}
	.lightbox-inner{position:relative;max-width:min(96vw,1200px);max-height:92vh;display:flex;flex-direction:column;gap:8px}
	.lightbox-bar{display:flex;justify-content:space-between;align-items:center;gap:8px}
	.lightbox-img{max-width:100%;max-height:calc(92vh - 44px);object-fit:contain;border:1px solid #3a3f47;background:#0b0d11}
	@media (max-width:800px){.grid2{grid-template-columns:1fr}.row2{grid-template-columns:1fr}}
</style>

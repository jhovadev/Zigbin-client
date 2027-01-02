<script lang="ts">
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GiB
	const CHUNK_THRESHOLD = 400 * 1024; // 400 KiB

	type CreatedItem = {
		id: string;
		filename: string | null;
		size_bytes: number;
		protected: boolean;
		created_at: number;
		available_at: number | null;
		expires_at: number;
		max_downloads?: number | null;
		kind?: string;
		label?: string;
	};

	let isUploading = $state(false);
	let uploadProgress = $state(0);
	let createdPaste = $state<CreatedItem | null>(null);
	let createdItems = $state<CreatedItem[]>([]);
	let copiedId = $state<string | null>(null);
	let pasteError = $state('');
	let isDragging = $state(false);

	let content = $state('');
	let selectedFiles = $state<File[]>([]);
	let password = $state('');
	let showPassword = $state(false);
	let delayMs = $state('0');
	let maxDownloads = $state('');
	let bundleMode = $state<'separate' | 'bundle'>('bundle');

	// live session
	let startingSession = $state(false);
	let sessionPassword = $state('');
	let sessionTtl = $state('60');

	async function startLiveSession() {
		startingSession = true;
		pasteError = '';
		try {
			const res = await fetch('/api/sessions/create', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					title: 'kawaiibin live session',
					password: sessionPassword.trim() || undefined,
					ttl_seconds: Number(sessionTtl || '60') * 60
				})
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data?.message || `Failed to create session (${res.status})`);
			const id = String(data.id || '');
			const ownerToken = String(data.owner_token || '');
			if (!id || !ownerToken) throw new Error('Invalid session response');
			try { localStorage.setItem(`kawaiibin:session:${id}:owner`, ownerToken); } catch {}
			window.location.href = `/s/${encodeURIComponent(id)}`;
		} catch (e) {
			pasteError = e instanceof Error ? e.message : 'Failed to start live session';
		} finally {
			startingSession = false;
		}
	}

	let fileInput: HTMLInputElement | undefined = $state();

	const currentLocale = $derived(getLocale());
	const selectedTotalBytes = $derived(selectedFiles.reduce((n, f) => n + f.size, 0));
	const canSubmit = $derived(!isUploading && (selectedFiles.length > 0 || content.length > 0) && selectedTotalBytes <= MAX_FILE_SIZE);
	const lineCount = $derived(content ? content.split('\n').length : 1);
	const heroCatUrl = '/api/cat?k=hero';
	let heroLoaded = $state(false);
	let heroFailed = $state(false);

	function formatBytes(bytes: number): string {
		if (bytes === 0) return '0 B';
		const units = ['B', 'KB', 'MB', 'GB', 'TB'];
		const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
		const val = bytes / Math.pow(1024, i);
		return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
	}

	function formatTimestamp(timestampMs: number | null | undefined): string {
		if (!timestampMs) return '';
		const d = new Date(Number(timestampMs));
		return d.toLocaleString(currentLocale === 'es' ? 'es-ES' : 'en-US', {
			month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
		});
	}

	function kindFor(file: File | null): string {
		if (!file) return 'text';
		const t = file.type || '';
		if (t.startsWith('image/')) return 'image';
		if (t.startsWith('audio/')) return 'audio';
		if (t.startsWith('video/')) return 'video';
		if (t.startsWith('text/')) return 'text';
		return 'file';
	}

	function attachFiles(files: FileList | File[] | undefined) {
		if (!files || files.length === 0) return;
		const next = [...selectedFiles, ...Array.from(files)];
		const total = next.reduce((n, f) => n + f.size, 0);
		if (total > MAX_FILE_SIZE) { pasteError = 'Total exceeds 5 GB limit'; return; }
		selectedFiles = next;
		pasteError = '';
	}

	function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		attachFiles(input.files ?? undefined);
		if (fileInput) fileInput.value = '';
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDragging = false;
		attachFiles(e.dataTransfer?.files ?? undefined);
	}

	function clearFile(index?: number) {
		if (typeof index === 'number') selectedFiles = selectedFiles.filter((_, i) => i !== index);
		else selectedFiles = [];
		if (fileInput) fileInput.value = '';
	}

	async function uploadOne(payload: Blob, filename: string | null, contentType: string, kind: string, onProgress: (n: number) => void) {
		const headers: Record<string, string> = { 'Content-Type': contentType };
		if (filename) headers['X-Filename'] = encodeURIComponent(filename);
		const pw = String(password ?? '').trim();
		if (pw) headers['X-Password'] = pw;
		const delayNum = Number(delayMs);
		if (delayNum > 0) headers['X-Delay-Ms'] = String(delayNum);
		const mdRaw = String(maxDownloads ?? '').trim();
		const maxNum = Number(mdRaw);
		if (mdRaw && Number.isFinite(maxNum) && maxNum > 0) headers['X-Max-Downloads'] = String(Math.floor(maxNum));
		headers['X-Kind'] = kind;

		if (payload.size <= CHUNK_THRESHOLD) {
			const res = await fetch('/api/create', { method: 'POST', headers, body: payload });
			const data = await res.json();
			if (res.status === 201 && data.status === 'created') { onProgress(100); return data; }
			throw new Error(data.message || `Upload failed (${res.status})`);
		}

		const initRes = await fetch('/api/create?action=init', { method: 'POST', headers });
		const initData = await initRes.json();
		if (!initRes.ok || !initData.id) throw new Error(initData.message || `Failed to initialize upload (${initRes.status})`);
		const uploadId: string = initData.id;
		const chunkSize: number = initData.chunk_size || CHUNK_THRESHOLD;
		const totalChunks = Math.max(1, Math.ceil(payload.size / chunkSize));
		let finalData: any = null;
		for (let i = 0; i < totalChunks; i++) {
			const start = i * chunkSize;
			const end = Math.min(start + chunkSize, payload.size);
			const slice = payload.slice(start, end);
			const isFinal = i === totalChunks - 1 ? '1' : '0';
			const chunkRes = await fetch(`/api/create?action=chunk&id=${encodeURIComponent(uploadId)}&index=${i}&final=${isFinal}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: slice });
			const chunkData = await chunkRes.json();
			if (!chunkRes.ok) throw new Error(chunkData.message || `Chunk ${i} failed (${chunkRes.status})`);
			onProgress(Math.round(((i + 1) / totalChunks) * 100));
			if (isFinal === '1' && chunkData.status === 'created') finalData = chunkData;
		}
		if (!finalData) throw new Error('Upload did not complete');
		return finalData;
	}

	async function handleCreate(e: Event) {
		e.preventDefault();
		if (!canSubmit) return;
		if (selectedTotalBytes > MAX_FILE_SIZE) { pasteError = 'Total exceeds 5 GB limit'; return; }

		isUploading = true;
		uploadProgress = 0;
		pasteError = '';
		createdPaste = null;
		createdItems = [];

		try {
			const jobs: { payload: Blob; filename: string | null; contentType: string; kind: string; label: string }[] = [];
			if (content.length > 0) jobs.push({ payload: new Blob([content], { type: 'text/plain; charset=utf-8' }), filename: null, contentType: 'text/plain; charset=utf-8', kind: 'text', label: 'text note' });
			for (const f of selectedFiles) jobs.push({ payload: f, filename: f.name, contentType: f.type || 'application/octet-stream', kind: kindFor(f), label: f.name });

			const totalBytes = jobs.reduce((n, j) => n + j.payload.size, 0);
			if (totalBytes > MAX_FILE_SIZE) throw new Error('Payload exceeds 5 GB limit');
			let doneBytes = 0;
			if (bundleMode === 'bundle' && jobs.length > 1) {
				const manifest = {
					v: 1,
					type: 'kawaiibin-bundle',
					created_at: Date.now(),
					items: [] as any[]
				};
				const totalJobs = jobs.length + 1; // + manifest upload
				let doneJobs = 0;
				for (const job of jobs) {
					const data = await uploadOne(job.payload, job.filename, job.contentType, job.kind, (p) => {
						const overall = ((doneJobs + p / 100) / totalJobs) * 100;
						uploadProgress = Math.round(overall);
					});
					doneJobs += 1;
					createdItems = [...createdItems, { ...data, label: job.label }];
					manifest.items.push({
						id: data.id,
						name: job.filename || job.label,
						kind: job.kind,
						size_bytes: job.payload.size,
						protected: Boolean(password.trim()),
						max_downloads: data.max_downloads ?? (String(maxDownloads ?? '').trim() ? Number(maxDownloads) : null)
					});
					uploadProgress = Math.round((doneJobs / totalJobs) * 100);
				}
				const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json; charset=utf-8' });
				const manifestData = await uploadOne(manifestBlob, 'bundle.json', 'application/json; charset=utf-8', 'file', (p) => {
					const overall = ((doneJobs + p / 100) / totalJobs) * 100;
					uploadProgress = Math.round(overall);
				});
				createdPaste = { ...manifestData, label: 'bundle', filename: 'bundle.json', kind: 'file' };
				uploadProgress = 100;
			} else {
				for (const job of jobs) {
					const before = doneBytes;
					const data = await uploadOne(job.payload, job.filename, job.contentType, job.kind, (p) => {
						const current = job.payload.size * (p / 100);
						uploadProgress = Math.round(((before + current) / Math.max(1, totalBytes)) * 100);
					});
					doneBytes += job.payload.size;
					createdItems = [...createdItems, { ...data, label: job.label }];
					uploadProgress = Math.round((doneBytes / Math.max(1, totalBytes)) * 100);
				}
				createdPaste = createdItems[0] ?? null;
			}

			createdPaste = createdItems[0] ?? null;
			content = '';
			clearFile();
			password = '';
			delayMs = '0';
			maxDownloads = '';
		} catch (err: any) {
			const msg = (err && typeof err.message === 'string' && err.message) ? err.message : String(err ?? 'Connection lost');
			pasteError = msg;
		} finally {
			isUploading = false;
		}
	}

	function copyPasteLink(id: string) {
		const url = `${window.location.origin}/view?id=${id}`;
		navigator.clipboard.writeText(url);
		copiedId = id;
		setTimeout(() => { if (copiedId === id) copiedId = null; }, 1800);
	}

	function resetState() {
		createdPaste = null;
		createdItems = [];
		pasteError = '';
		uploadProgress = 0;
	}
</script>

<svelte:head>
	<title>{m.app_title()}</title>
	<meta name="description" content="kawaiibin · 24h encrypted paste & file drop with kawaii cats." />
</svelte:head>

<div class="kb-shell">
	<header class="kb-container kb-topbar">
		<div>
			<a href="/" class="kb-brand">
				<span class="kb-brand-mark">kawaiibin</span>
				<span class="kb-brand-sub">[ encrypted drop ]</span>
			</a>
			<p class="kb-tagline">drop text, images, audio, files. auto-deletes in 24h. optional password + burn-after-read.</p>
		</div>

		<nav class="kb-nav" aria-label="Primary">
			<a href="/view" class="kb-btn-secondary">{m.view_tab()}</a>
			<div class="kb-locale" aria-label="Language">
				<button type="button" class="kb-locale-btn" data-active={currentLocale === 'en'} onclick={() => setLocale('en')}>en</button>
				<button type="button" class="kb-locale-btn" data-active={currentLocale === 'es'} onclick={() => setLocale('es')}>es</button>
			</div>
		</nav>
	</header>

	<main class="kb-container">
		<div class="kb-hero-grid">
			<section class="kb-hero-copy" aria-label="Intro">
				<p class="kb-label" style="margin-bottom:0.5rem;">~/kawaiibin $ upload --ttl 24h --max 5gb</p>
				<h1 class="kb-title">share files<br /><span class="kb-title-accent">like a cat.</span></h1>
				<p class="kb-lead">Encrypted at rest (AES-256-GCM). No account. Paste text or drop multiple files. Link expires in 24 hours.</p>
				<pre class="kb-ascii" aria-label="ASCII cat">      /\_/\
     ( o.o )  &lt; drop it
     &gt; ^ &lt;    i keep it 24h
    /|   |\   then poof~
   (_|   |_)</pre>
				<div class="kb-cat-rail" style="margin-top:0.85rem;">
					<span class="kb-cat-chip">multi-file</span>
					<span class="kb-cat-chip">password</span>
					<span class="kb-cat-chip">burn-after-read</span>
					<span class="kb-cat-chip">5 GB</span>
				</div>
			</section>

			<aside class="kb-mascot-card" aria-label="Kawaii cat mascot">
				<div class="kb-mascot-frame" style="position:relative;">
					{#if !heroFailed}
						<img
							src={heroCatUrl}
							alt=""
							class="kb-mascot-img"
							loading="lazy"
							decoding="async"
							fetchpriority="low"
							width="480"
							height="600"
							onload={() => (heroLoaded = true)}
							onerror={() => (heroFailed = true)}
							style={`opacity:${heroLoaded ? '0.88' : '0'};`}
						/>
					{/if}
					{#if !heroLoaded}
						<div style="position:absolute; inset:0.35rem; display:flex; align-items:center; justify-content:center; border:1px solid var(--border); background:#0a0c09;">
							<pre style="margin:0; white-space:pre; color:var(--accent); font-family:var(--font-mono); font-size:0.9rem; line-height:1.2;"> /\_/\
( ._. )  loading...
 &gt;🍪&lt;</pre>
						</div>
					{/if}
				</div>
				<div class="kb-mascot-meta">
					<span>kawaii cat (live from cataas)</span>
					<a href="https://cataas.com/" target="_blank" rel="noreferrer noopener">cataas.com</a>
				</div>
			</aside>
		</div>

		<hr class="kb-divider" />

		<div class="kb-panel p-4 sm:p-5">
			{#if createdItems.length === 0}
				<form onsubmit={handleCreate} class="space-y-4">
					<div class="kb-dropzone" data-dragging={isDragging}
						role="region" aria-label="Paste or file dropzone"
						ondragover={(e) => { e.preventDefault(); isDragging = true; }}
						ondragleave={() => (isDragging = false)}
						ondrop={handleDrop}>
						{#if selectedFiles.length > 0}
							<div class="p-4 space-y-2">
								<div class="flex items-center justify-between gap-3">
									<div class="text-xs kb-mono" style="color: var(--ink-muted);">{selectedFiles.length} file(s) · {formatBytes(selectedTotalBytes)}</div>
									<button type="button" onclick={() => clearFile()} class="kb-btn-secondary shrink-0">clear all</button>
								</div>
								<div class="space-y-1.5 max-h-52 overflow-auto pr-1">
									{#each selectedFiles as file, i}
										<div class="flex items-center justify-between gap-3 px-2 py-1.5 rounded-[2px]" style="background: var(--surface-subtle); border: 1px solid var(--border);">
											<div class="min-w-0">
												<div class="text-xs kb-mono truncate" style="color: var(--ink);">{file.name}</div>
												<div class="text-[11px] kb-mono" style="color: var(--ink-subtle);">{kindFor(file)} · {formatBytes(file.size)}</div>
											</div>
											<button type="button" onclick={() => clearFile(i)} class="kb-btn-secondary shrink-0 !px-2 !py-1 text-xs">remove</button>
										</div>
									{/each}
								</div>
								<label class="kb-btn-secondary cursor-pointer w-full justify-center mt-1">
									<input bind:this={fileInput} type="file" multiple onchange={handleFileSelect} class="sr-only" />
									<span>+ add more files</span>
								</label>
							</div>
						{:else}
							<div class="flex min-h-[220px] sm:min-h-[260px]">
								<div aria-hidden="true" class="py-3 px-2.5 text-right select-none kb-mono text-xs leading-5 shrink-0"
									style="background: var(--surface); color: var(--ink-subtle); border-right: 2px solid var(--border); min-width: 2.8rem;">
									{#each Array(Math.min(Math.max(1, lineCount), 200)) as _, i}
										<div class="h-5">{i + 1}</div>
									{/each}
								</div>
								<textarea bind:value={content} placeholder={m.paste_placeholder()} class="flex-1 bg-transparent p-3 outline-none border-none resize-none kb-mono text-[13px] leading-5 min-h-full" style="color: var(--ink);"></textarea>
							</div>
						{/if}

						<div class="px-3 py-2 flex items-center justify-between gap-3 text-xs" style="background: var(--surface); border-top: 2px solid var(--border); color: var(--ink-subtle);">
							<span class="kb-mono">max 5 GB total · text/image/audio/any</span>
							<label class="kb-btn-secondary cursor-pointer">
								<input bind:this={fileInput} type="file" multiple onchange={handleFileSelect} class="sr-only" />
								<span>{selectedFiles.length > 0 ? 'add files' : 'attach files'}</span>
							</label>
						</div>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div>
							<label for="password" class="kb-label">{m.label_password()}</label>
							<div class="flex gap-1.5">
								<input id="password" type={showPassword ? 'text' : 'password'} bind:value={password} autocomplete="new-password" placeholder="••••••••" class="kb-input flex-1" />
								<button type="button" onclick={() => (showPassword = !showPassword)} class="kb-btn-secondary shrink-0" aria-label={showPassword ? 'Hide password' : 'Show password'}>
									{showPassword ? 'hide' : 'show'}
								</button>
							</div>
						</div>
						<div>
							<label for="delayMs" class="kb-label">{m.label_delay()}</label>
							<select id="delayMs" bind:value={delayMs} class="kb-input cursor-pointer">
								<option value="0">{m.delay_none()}</option>
								<option value="300000">{m.delay_5m()}</option>
								<option value="1800000">{m.delay_30m()}</option>
								<option value="3600000">{m.delay_1h()}</option>
								<option value="21600000">{m.delay_6h()}</option>
								<option value="43200000">{m.delay_12h()}</option>
							</select>
						</div>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div>
							<label for="maxDownloads" class="kb-label">max downloads (optional)</label>
							<input id="maxDownloads" type="number" min="1" max="10000" bind:value={maxDownloads} placeholder="e.g. 1 (burn after read)" class="kb-input" />
							<p class="text-[11px] mt-1 kb-mono" style="color: var(--ink-subtle);">leave empty for unlimited (until 24h expiry). applies to each uploaded item.</p>
						</div>
						<div>
							<span class="kb-label">share mode (when multiple files)</span>
							<div class="flex gap-2 flex-wrap">
								<button type="button" class={bundleMode === 'bundle' ? 'kb-btn-primary !px-3 !py-2' : 'kb-btn-secondary !px-3 !py-2'} onclick={() => (bundleMode = 'bundle')}>one link (bundle)</button>
								<button type="button" class={bundleMode === 'separate' ? 'kb-btn-primary !px-3 !py-2' : 'kb-btn-secondary !px-3 !py-2'} onclick={() => (bundleMode = 'separate')}>separate links</button>

								<div class="ml-auto flex flex-wrap items-end gap-2">
									<label class="block"><span class="kb-label">session pass (opt)</span><input class="kb-input !w-36" type="password" bind:value={sessionPassword} placeholder="optional" /></label>
									<label class="block"><span class="kb-label">ttl min</span><input class="kb-input !w-20" type="number" min="5" max="1440" bind:value={sessionTtl} /></label>
									<button type="button" class="kb-btn-secondary !px-3 !py-2" onclick={startLiveSession} disabled={startingSession}>
										{startingSession ? 'starting...' : 'start live session'}
									</button>
								</div>
							</div>
							<p class="text-[11px] mt-1 kb-mono" style="color: var(--ink-subtle);">bundle = one share link that opens a page with all files. separate = one link per file.</p>
						</div>
					</div>

					{#if isUploading}
						<div class="space-y-1.5" aria-live="polite">
							<div class="w-full h-3 overflow-hidden" style="background: #0a0c09; border: 2px solid var(--border);">
								<div class="h-full" style="background: var(--accent); transform-origin: left; transform: scaleX({uploadProgress / 100}); transition: transform 120ms linear;"></div>
							</div>
							<div class="text-xs kb-mono text-right" style="color: var(--ink-muted);">uploading… {uploadProgress}%</div>
						</div>
					{/if}

					{#if pasteError}
						<div class="kb-error" role="alert">! {pasteError}</div>
					{/if}

					<button type="submit" disabled={!canSubmit} class="kb-btn-primary w-full">
						{isUploading ? m.btn_pasting() : `upload ${selectedFiles.length + (content.length > 0 ? 1 : 0)}`}
					</button>
					<p class="text-[11px] kb-mono" style="color: var(--ink-subtle);">tip: you can mix a text note + multiple files in one go. choose one bundle link or separate links.</p>
				</form>
			{:else}
				<div class="space-y-4">
					<div class="kb-ok flex items-center justify-between gap-3">
						<span class="font-medium">=^.^= {m.paste_success()}</span>
						<span class="kb-mono text-xs">{createdItems.length} item(s) · {formatBytes(createdItems.reduce((n, i) => n + i.size_bytes, 0))}</span>
					</div>

					{#if createdPaste && createdPaste.label === 'bundle'}
						<div class="kb-result-card" style="border-color: var(--accent);">
							<div class="flex flex-wrap items-start justify-between gap-3">
								<div class="min-w-0">
									<div class="kb-mono text-sm font-semibold" style="color: var(--accent);">bundle link (all files)</div>
									<div class="text-xs kb-mono mt-1 break-all" style="color: var(--ink-muted);">{createdPaste.id} · {createdItems.length} items</div>
									<div class="text-[11px] kb-mono mt-1" style="color: var(--ink-subtle);">share this one link to show/download everything together.</div>
								</div>
								<div class="flex gap-2 shrink-0">
									<a class="kb-btn-secondary" href={`/view?id=${createdPaste.id}`} target="_blank" rel="noreferrer">open</a>
									<button type="button" class="kb-btn-primary" onclick={() => copyPasteLink(createdPaste!.id)}>{copiedId === createdPaste.id ? m.btn_copied() : m.btn_copy_link()}</button>
								</div>
							</div>
							<input readonly type="text" aria-label="Bundle shareable link" value={`${typeof window !== 'undefined' ? window.location.origin : ''}/view?id=${createdPaste.id}`} class="kb-input mt-2" />
						</div>
					{/if}

					<div class="space-y-3">
						{#if createdPaste && createdPaste.label === 'bundle'}
							<div class="text-xs kb-mono" style="color: var(--ink-muted);">items inside this bundle:</div>
						{/if}
						{#each createdItems as item}
							<div class="kb-result-card">
								<div class="flex flex-wrap items-start justify-between gap-3">
									<div class="min-w-0">
										<div class="kb-mono text-sm font-semibold" style="color: var(--ink);">{item.label || item.filename || item.id}</div>
										<div class="text-xs kb-mono mt-1 break-all" style="color: var(--ink-muted);">
											{item.id} · {item.kind || 'file'} · {formatBytes(item.size_bytes)}
											{#if item.max_downloads} · max {item.max_downloads} download(s){/if}
										</div>
										<div class="text-[11px] kb-mono mt-1" style="color: var(--ink-subtle);">
											deletes {formatTimestamp(item.expires_at)}{#if item.available_at} · unlocks {formatTimestamp(item.available_at)}{/if}
										</div>
									</div>
									<div class="flex gap-2 shrink-0">
										<a class="kb-btn-secondary" href={`/view?id=${item.id}`} target="_blank" rel="noreferrer">open</a>
										<button type="button" class="kb-btn-primary" onclick={() => copyPasteLink(item.id)}>{copiedId === item.id ? m.btn_copied() : 'copy item link'}</button>
									</div>
								</div>
								<input readonly type="text" aria-label={`Shareable link for ${item.id}`} value={`${typeof window !== 'undefined' ? window.location.origin : ''}/view?id=${item.id}`} class="kb-input mt-2" />
							</div>
						{/each}
					</div>

					<button type="button" onclick={resetState} class="kb-btn-secondary w-full py-2">{m.btn_create_another()}</button>
				</div>
			{/if}
		</div>

		<div class="kb-footer-note kb-container">
			<span>kawaiibin · encrypted · 24h ttl · 5gb max · no logs of content</span>
			<span style="color:var(--accent);">meow~</span>
		</div>
	</main>
</div>

<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	let retrieveId = $state('');
	let isRetrieving = $state(false);
	type BundleItem = { id: string; name?: string; kind?: string; size_bytes?: number; protected?: boolean; max_downloads?: number | null };
	let retrievedItem = $state<{
		is_file: boolean;
		content?: string;
		filename: string | null;
		size_bytes: number;
		expires_at: number | null;
		passwordUsed: string;
		kind?: string;
		max_downloads?: number | null;
		download_count?: number | null;
	} | null>(null);
	let bundleItems = $state<BundleItem[] | null>(null);
	let retrieveError = $state('');
	let copied = $state(false);

	let decryptionRequired = $state(false);
	let retrievePassword = $state('');
	let decryptionError = $state('');

	const currentLocale = $derived(getLocale());
	const lineCount = $derived(
		retrievedItem && !retrievedItem.is_file && retrievedItem.content
			? retrievedItem.content.split('\n').length
			: 0
	);

	function formatBytes(bytes: number): string {
		if (!bytes) return '0 B';
		const units = ['B', 'KB', 'MB', 'GB', 'TB'];
		const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
		const val = bytes / Math.pow(1024, i);
		return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
	}

	function formatTimestamp(timestampMs: number | string | null | undefined): string {
		if (!timestampMs) return '';
		const d = new Date(Number(timestampMs));
		return d.toLocaleString(currentLocale === 'es' ? 'es-ES' : 'en-US', {
			month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
		});
	}

	async function handleRetrieve(e?: Event) {
		if (e) e.preventDefault();
		const id = String(retrieveId ?? '').trim();
		if (!id || isRetrieving) return;

		isRetrieving = true;
		retrieveError = '';
		retrievedItem = null;
		decryptionRequired = false;
		decryptionError = '';

		const pw = String(retrievePassword ?? '').trim();
		try {
			const params = new URLSearchParams();
			if (pw) params.set('pw', pw);
			params.set('consume', '1');
			const url = `/api/get/${encodeURIComponent(id)}?${params.toString()}`;
			const res = await fetch(url);
			const data = await res.json();

			if (data.status === 'success') {
				retrievedItem = {
					is_file: Boolean(data.is_file),
					content: data.content,
					filename: data.filename,
					size_bytes: data.size_bytes ?? 0,
					expires_at: data.expires_at ?? null,
					passwordUsed: pw,
					kind: data.kind,
					max_downloads: data.max_downloads ?? null,
					download_count: data.download_count ?? null
				};
				bundleItems = null;
				if (!data.is_file && typeof data.content === 'string') {
					try {
						const parsed = JSON.parse(data.content);
						if (parsed && parsed.type === 'kawaiibin-bundle' && Array.isArray(parsed.items)) {
							bundleItems = parsed.items.filter((x: any) => x && typeof x.id === 'string');
						}
					} catch { /* not a bundle */ }
				}
				retrievePassword = '';
			} else if (data.status === 'protected') {
				decryptionRequired = true;
			} else if (data.status === 'error') {
				if (data.error_type === 'invalid_password') {
					decryptionRequired = true;
					decryptionError = m.error_invalid_pw();
				} else if (data.error_type === 'expired') {
					retrieveError = data.message === 'download limit reached' ? 'This item reached its download limit and was deleted.' : m.error_expired();
				} else if (data.error_type === 'early') {
					const tStr = formatTimestamp(data.available_at);
					retrieveError = `${m.error_early()} ${m.error_early_time({ time: tStr })}`;
				} else if (data.error_type === 'not_found') {
					retrieveError = m.error_not_found();
				} else {
					retrieveError = data.message || 'Retrieval failed';
				}
			}
		} catch (err: any) {
			const msg = (err && typeof err.message === 'string' && err.message) ? err.message : String(err ?? 'Connection failed');
			retrieveError = msg;
		} finally {
			isRetrieving = false;
		}
	}

	function getDownloadUrl(): string {
		const id = encodeURIComponent(String(retrieveId ?? '').trim());
		const pw = retrievedItem?.passwordUsed ? `&pw=${encodeURIComponent(retrievedItem.passwordUsed)}` : '';
		return `/api/get/${id}?download=1${pw}`;
	}

	function copyContent() {
		if (!retrievedItem?.content) return;
		navigator.clipboard.writeText(retrievedItem.content);
		copied = true;
		setTimeout(() => { copied = false; }, 1800);
	}

	onMount(() => {
		const idParam = page.url.searchParams.get('id') || page.url.searchParams.get('view') || page.url.searchParams.get('p');
		if (idParam) {
			retrieveId = idParam;
			handleRetrieve();
		}
	});
</script>

<svelte:head>
	<title>{m.app_title()} — {m.view_tab()}</title>
	<meta name="description" content="Retrieve an encrypted kawaiibin drop." />
</svelte:head>

<div class="kb-shell">
	<header class="kb-container kb-topbar">
		<div>
			<a href="/" class="kb-brand">
				<span class="kb-brand-mark">kawaiibin</span>
				<span class="kb-brand-sub">[ retrieve ]</span>
			</a>
			<p class="kb-tagline">enter an id, unlock if needed, download before it poofs.</p>
		</div>

		<nav class="kb-nav" aria-label="Primary">
			<a href="/" class="kb-btn-secondary">{m.create_tab()}</a>
			<div class="kb-locale" aria-label="Language">
				<button type="button" class="kb-locale-btn" data-active={currentLocale === 'en'} onclick={() => setLocale('en')}>en</button>
				<button type="button" class="kb-locale-btn" data-active={currentLocale === 'es'} onclick={() => setLocale('es')}>es</button>
			</div>
		</nav>
	</header>

	<main class="kb-container">
		<div class="kb-panel p-4 sm:p-5">
			<div class="flex items-start justify-between gap-4 mb-4 flex-wrap">
				<div>
					<p class="kb-label" style="margin-bottom:0.35rem;">~/kawaiibin $ fetch --id &lt;id&gt;</p>
					<h1 class="kb-title" style="font-size:clamp(2rem,5vw,3.2rem); max-width:none;">retrieve drop</h1>
				</div>
				<pre class="kb-ascii" style="margin:0; padding:0.5rem 0.7rem; font-size:0.68rem;" aria-label="ASCII cat"> /\_/\
( -.- ) zzz?
 &gt;   &lt;</pre>
			</div>

			{#if !retrievedItem}
				<form onsubmit={handleRetrieve} class="space-y-4">
					<div>
						<label for="retrieveId" class="kb-label">{m.view_paste_id()}</label>
						<div class="flex gap-2">
							<input id="retrieveId" type="text" bind:value={retrieveId} required placeholder="abc12345" class="kb-input flex-1" autocomplete="off" spellcheck="false" />
							<button type="submit" disabled={!(String(retrieveId ?? '').trim()) || isRetrieving} class="kb-btn-primary shrink-0">
								{isRetrieving && !decryptionRequired ? m.btn_retrieving() : m.btn_retrieve()}
							</button>
						</div>
					</div>

					{#if decryptionRequired}
						<div class="p-3.5 space-y-3" style="background: #0d0f0c; border: 2px solid var(--border);">
							<div>
								<div class="text-sm font-medium" style="color: var(--ink);">🔒 {m.pw_required_title()}</div>
								<p class="text-xs mt-0.5" style="color: var(--ink-muted);">{m.pw_required_desc()}</p>
							</div>
							<div class="flex gap-2">
								<input type="password" bind:value={retrievePassword} placeholder={m.pw_placeholder()} class="kb-input flex-1" />
								<button type="button" onclick={() => handleRetrieve()} disabled={!(String(retrievePassword ?? '').trim()) || isRetrieving} class="kb-btn-primary shrink-0">
									{isRetrieving ? '...' : m.btn_decrypt()}
								</button>
							</div>
							{#if decryptionError}
								<div class="kb-error" role="alert">! {decryptionError}</div>
							{/if}
						</div>
					{/if}

					{#if retrieveError}
						<div class="kb-error" role="alert">! {retrieveError}</div>
					{/if}
				</form>
			{:else if retrievedItem.is_file}
				<div class="space-y-3">
					<div class="kb-result-card">
						<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
							<div class="min-w-0">
								<div class="text-sm font-medium kb-mono truncate" style="color: var(--ink);">
									{retrievedItem.filename || `kawaiibin_${retrieveId}.bin`}
								</div>
								<div class="text-xs kb-mono mt-1" style="color: var(--ink-muted);">
									{retrieveId} · {retrievedItem.kind || 'file'} · {formatBytes(retrievedItem.size_bytes)}
									{#if retrievedItem.expires_at}<span> · {m.expires_at()} {formatTimestamp(retrievedItem.expires_at)}</span>{/if}
									{#if retrievedItem.max_downloads}<span> · limit {retrievedItem.max_downloads}</span>{/if}
								</div>
							</div>
							<div class="flex items-center gap-2 shrink-0">
								<a href={getDownloadUrl()} download class="kb-btn-primary">download</a>
								<button type="button" onclick={() => { retrievedItem = null; bundleItems = null; retrieveId = ''; retrievePassword = ''; }} class="kb-btn-secondary">close</button>
							</div>
						</div>
					</div>
					<p class="text-[11px] kb-mono" style="color: var(--ink-subtle);">note: if max downloads is set, downloading may consume the last allowed view.</p>
				</div>
			{:else if bundleItems}
				<div class="space-y-3">
					<div class="kb-result-card" style="border-color: var(--accent);">
						<div class="flex flex-wrap items-start justify-between gap-3">
							<div>
								<div class="kb-mono text-sm font-semibold" style="color: var(--accent);">bundle · {bundleItems.length} item(s)</div>
								<div class="text-xs kb-mono mt-1" style="color: var(--ink-muted);">{retrieveId} · one link, multiple files</div>
								<div class="text-[11px] kb-mono mt-1" style="color: var(--ink-subtle);">downloads count per file (if max-download limits were set).</div>
							</div>
							<button type="button" onclick={() => { retrievedItem = null; bundleItems = null; retrieveId = ''; retrievePassword = ''; }} class="kb-btn-secondary">close</button>
						</div>
					</div>
					{#each bundleItems as item}
						<div class="kb-result-card">
							<div class="flex flex-wrap items-start justify-between gap-3">
								<div class="min-w-0">
									<div class="kb-mono text-sm font-semibold" style="color: var(--ink);">{item.name || item.id}</div>
									<div class="text-xs kb-mono mt-1 break-all" style="color: var(--ink-muted);">
										{item.id} · {item.kind || 'file'}{#if item.size_bytes} · {formatBytes(item.size_bytes)}{/if}{#if item.max_downloads} · max {item.max_downloads}{/if}
									</div>
								</div>
								<div class="flex gap-2 shrink-0">
									<a class="kb-btn-secondary" href={`/view?id=${encodeURIComponent(item.id)}`} target="_blank" rel="noreferrer">open</a>
									<a class="kb-btn-primary" href={retrievedItem?.passwordUsed ? `/api/get/${encodeURIComponent(item.id)}?download=1&pw=${encodeURIComponent(retrievedItem.passwordUsed)}` : `/api/get/${encodeURIComponent(item.id)}?download=1`} download>download</a>
								</div>
							</div>
						</div>
					{/each}
				</div>
			{:else}
				<div class="space-y-3">
					<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2" style="background: #0d0f0c; border: 2px solid var(--border);">
						<div class="flex items-center gap-3 text-xs kb-mono min-w-0 flex-wrap">
							<span class="font-semibold" style="color: var(--ink);">{retrieveId}</span>
							<span style="color: var(--ink-subtle);">{retrievedItem.kind || 'text'} · {formatBytes(retrievedItem.size_bytes)}</span>
							{#if retrievedItem.expires_at}<span style="color: var(--ink-subtle);">· deletes {formatTimestamp(retrievedItem.expires_at)}</span>{/if}
						</div>
						<div class="flex items-center gap-1.5">
							{#if retrievedItem.content !== undefined}
								<button type="button" onclick={copyContent} class="kb-btn-secondary">{copied ? m.btn_copied() : 'copy'}</button>
							{/if}
							<a href={getDownloadUrl()} download class="kb-btn-primary py-1.5 px-3 text-xs">download</a>
							<button type="button" onclick={() => { retrievedItem = null; bundleItems = null; retrieveId = ''; retrievePassword = ''; }} class="kb-btn-secondary">close</button>
						</div>
					</div>

					<div class="flex max-h-[420px] overflow-auto" style="background: #0d0f0c; border: 2px solid var(--border);">
						<div aria-hidden="true" class="py-3 px-2.5 text-right select-none kb-mono text-xs leading-5 shrink-0" style="background: var(--surface); color: var(--ink-subtle); border-right: 2px solid var(--border); min-width: 2.8rem;">
							{#each Array(Math.min(Math.max(1, lineCount), 500)) as _, i}
								<div class="h-5">{i + 1}</div>
							{/each}
						</div>
						<pre class="flex-1 p-3 kb-mono text-[13px] leading-5 overflow-x-auto whitespace-pre" style="color: var(--ink);">{retrievedItem.content}</pre>
					</div>
				</div>
			{/if}
		</div>

		<div class="kb-footer-note kb-container">
			<span>kawaiibin · encrypted · 24h ttl · 5gb max</span>
			<span style="color:var(--accent);">=^.^=</span>
		</div>
	</main>
</div>

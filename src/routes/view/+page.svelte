<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	let retrieveId = $state('');
	let isRetrieving = $state(false);
	let retrievedItem = $state<{
		is_file: boolean;
		content?: string;
		filename: string | null;
		size_bytes: number;
		expires_at: number | null;
		passwordUsed: string;
	} | null>(null);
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
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	async function handleRetrieve(e?: Event) {
		if (e) e.preventDefault();
		const id = retrieveId.trim();
		if (!id || isRetrieving) return;

		isRetrieving = true;
		retrieveError = '';
		retrievedItem = null;
		decryptionRequired = false;
		decryptionError = '';

		const pw = retrievePassword.trim();

		try {
			const url = `/api/get/${encodeURIComponent(id)}` + (pw ? `?pw=${encodeURIComponent(pw)}` : '');
			const res = await fetch(url);
			const data = await res.json();

			if (data.status === 'success') {
				retrievedItem = {
					is_file: Boolean(data.is_file),
					content: data.content,
					filename: data.filename,
					size_bytes: data.size_bytes ?? 0,
					expires_at: data.expires_at ?? null,
					passwordUsed: pw
				};
				retrievePassword = '';
			} else if (data.status === 'protected') {
				decryptionRequired = true;
			} else if (data.status === 'error') {
				if (data.error_type === 'invalid_password') {
					decryptionRequired = true;
					decryptionError = m.error_invalid_pw();
				} else if (data.error_type === 'expired') {
					retrieveError = m.error_expired();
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
			retrieveError = err.message || 'Connection failed';
		} finally {
			isRetrieving = false;
		}
	}

	function getDownloadUrl(): string {
		const id = encodeURIComponent(retrieveId.trim());
		const pw = retrievedItem?.passwordUsed
			? `&pw=${encodeURIComponent(retrievedItem.passwordUsed)}`
			: '';
		return `/api/get/${id}?download=1${pw}`;
	}

	function copyContent() {
		if (!retrievedItem?.content) return;
		navigator.clipboard.writeText(retrievedItem.content);
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 2000);
	}

	onMount(() => {
		const idParam =
			page.url.searchParams.get('id') ||
			page.url.searchParams.get('view') ||
			page.url.searchParams.get('p');
		if (idParam) {
			retrieveId = idParam;
			handleRetrieve();
		}
	});
</script>

<svelte:head>
	<title>{m.app_title()} — {m.view_tab()}</title>
	<meta name="description" content={m.app_subtitle()} />
</svelte:head>

<div class="kb-shell">
	<header class="kb-container flex items-center justify-between gap-4 pb-4">
		<div class="flex items-baseline gap-3 min-w-0">
			<a
				href="/"
				class="text-lg font-semibold tracking-tight kb-mono"
				style="color: var(--ink);"
			>
				{m.app_title()}
			</a>
			<span class="text-xs truncate hidden sm:inline" style="color: var(--ink-subtle);">
				{m.app_subtitle()}
			</span>
		</div>

		<nav class="flex items-center gap-2 shrink-0">
			<a href="/" class="kb-btn-secondary">
				{m.create_tab()}
			</a>
			<div
				class="flex items-center p-0.5 rounded-[var(--radius-sm)]"
				style="background: var(--surface); border: 1px solid var(--border);"
			>
				<button
					type="button"
					onclick={() => setLocale('en')}
					class="px-2 py-1 text-xs kb-mono rounded-[4px] cursor-pointer"
					style="background: {currentLocale === 'en' ? 'var(--surface-subtle)' : 'transparent'}; color: {currentLocale === 'en' ? 'var(--ink)' : 'var(--ink-subtle)'};"
				>
					en
				</button>
				<button
					type="button"
					onclick={() => setLocale('es')}
					class="px-2 py-1 text-xs kb-mono rounded-[4px] cursor-pointer"
					style="background: {currentLocale === 'es' ? 'var(--surface-subtle)' : 'transparent'}; color: {currentLocale === 'es' ? 'var(--ink)' : 'var(--ink-subtle)'};"
				>
					es
				</button>
			</div>
		</nav>
	</header>

	<main class="kb-container flex-1 flex flex-col justify-center">
		<div class="kb-panel p-4 sm:p-5">
			{#if !retrievedItem}
				<form onsubmit={handleRetrieve} class="space-y-4">
					<div>
						<label for="retrieveId" class="kb-label">
							{m.view_paste_id()}
						</label>
						<div class="flex gap-2">
							<input
								id="retrieveId"
								type="text"
								bind:value={retrieveId}
								required
								placeholder="abc12345"
								class="kb-input flex-1"
							/>
							<button
								type="submit"
								disabled={!retrieveId.trim() || isRetrieving}
								class="kb-btn-primary shrink-0"
							>
								{isRetrieving && !decryptionRequired ? m.btn_retrieving() : m.btn_retrieve()}
							</button>
						</div>
					</div>

					{#if decryptionRequired}
						<div
							class="p-3.5 rounded-[var(--radius-sm)] space-y-3"
							style="background: var(--bg); border: 1px solid var(--border);"
						>
							<div>
								<div class="text-sm font-medium" style="color: var(--ink);">
									{m.pw_required_title()}
								</div>
								<p class="text-xs mt-0.5" style="color: var(--ink-muted);">
									{m.pw_required_desc()}
								</p>
							</div>
							<div class="flex gap-2">
								<input
									type="password"
									bind:value={retrievePassword}
									placeholder={m.pw_placeholder()}
									class="kb-input flex-1"
								/>
								<button
									type="button"
									onclick={() => handleRetrieve()}
									disabled={!retrievePassword.trim() || isRetrieving}
									class="kb-btn-primary shrink-0"
								>
									{isRetrieving ? '...' : m.btn_decrypt()}
								</button>
							</div>
							{#if decryptionError}
								<div class="kb-error" role="alert">{decryptionError}</div>
							{/if}
						</div>
					{/if}

					{#if retrieveError}
						<div class="kb-error" role="alert">
							{retrieveError}
						</div>
					{/if}
				</form>
			{:else}
				<div class="space-y-3">
					<div
						class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)]"
						style="background: var(--bg); border: 1px solid var(--border);"
					>
						<div class="flex items-center gap-3 text-xs kb-mono min-w-0">
							<span class="font-semibold" style="color: var(--ink);">{retrieveId}</span>
							{#if retrievedItem.filename}
								<span class="truncate" style="color: var(--ink-muted);">
									{retrievedItem.filename}
								</span>
							{/if}
							<span style="color: var(--ink-subtle);">
								{formatBytes(retrievedItem.size_bytes)}
							</span>
						</div>

						<div class="flex items-center gap-1.5">
							{#if !retrievedItem.is_file && retrievedItem.content !== undefined}
								<button type="button" onclick={copyContent} class="kb-btn-secondary">
									{copied ? m.btn_copied() : 'Copy'}
								</button>
							{/if}
							<a href={getDownloadUrl()} download class="kb-btn-primary py-1.5 px-3 text-xs">
								Download
							</a>
							<button
								type="button"
								onclick={() => {
									retrievedItem = null;
									retrieveId = '';
									retrievePassword = '';
								}}
								class="kb-btn-secondary"
								aria-label="Close"
							>
								Close
							</button>
						</div>
					</div>

					{#if retrievedItem.is_file}
						<div
							class="p-6 rounded-[var(--radius-sm)] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
							style="background: var(--bg); border: 1px solid var(--border);"
						>
							<div class="min-w-0">
								<div class="text-sm font-medium kb-mono truncate" style="color: var(--ink);">
									{retrievedItem.filename || `kawaiibin_${retrieveId}.bin`}
								</div>
								<div class="text-xs kb-mono mt-1" style="color: var(--ink-muted);">
									{formatBytes(retrievedItem.size_bytes)}
									{#if retrievedItem.expires_at}
										<span> · {m.expires_at()} {formatTimestamp(retrievedItem.expires_at)}</span>
									{/if}
								</div>
							</div>
							<a href={getDownloadUrl()} download class="kb-btn-primary shrink-0">
								Download file
							</a>
						</div>
					{:else}
						<div
							class="flex max-h-[420px] rounded-[var(--radius-sm)] overflow-auto"
							style="background: var(--bg); border: 1px solid var(--border);"
						>
							<div
								aria-hidden="true"
								class="py-3 px-2.5 text-right select-none kb-mono text-xs leading-5 shrink-0"
								style="background: var(--surface); color: var(--ink-subtle); border-right: 1px solid var(--border); min-width: 2.75rem;"
							>
								{#each Array(Math.min(Math.max(1, lineCount), 500)) as _, i}
									<div class="h-5">{i + 1}</div>
								{/each}
							</div>
							<pre
								class="flex-1 p-3 kb-mono text-[13px] leading-5 overflow-x-auto whitespace-pre"
								style="color: var(--ink);"
							>{retrievedItem.content}</pre>
						</div>
					{/if}
				</div>
			{/if}
		</div>
	</main>

	<footer
		class="kb-container pt-4 mt-4 flex items-center justify-between text-xs"
		style="color: var(--ink-subtle); border-top: 1px solid var(--border);"
	>
		<span class="kb-mono">kawaiibin</span>
		<span>{m.app_subtitle()}</span>
	</footer>
</div>

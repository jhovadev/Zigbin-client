<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	// --- State: Retrieve Paste ---
	let retrieveId = $state('');
	let isRetrieving = $state(false);
	let retrievedPaste = $state<{
		content: string;
		filename: string | null;
		expiresAt?: string;
	} | null>(null);
	let retrieveError = $state('');

	// --- Decryption States ---
	let decryptionRequired = $state(false);
	let retrievePassword = $state('');
	let decryptionError = $state('');

	// --- Derived States ---
	const retrievedLinesCount = $derived(retrievedPaste ? retrievedPaste.content.split('\n').length : 0);
	const currentLocale = $derived(getLocale());

	// --- Helper: Format Time ---
	function formatTimestamp(timestampMs: number | string | undefined): string {
		if (!timestampMs) return '';
		const d = new Date(Number(timestampMs));
		return d.toLocaleString(currentLocale === 'es' ? 'es-ES' : 'en-US', {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	// --- Action: Retrieve Paste ---
	async function handleRetrievePaste(e?: Event) {
		if (e) e.preventDefault();
		if (!retrieveId.trim() || isRetrieving) return;

		isRetrieving = true;
		retrieveError = '';
		retrievedPaste = null;
		decryptionRequired = false;
		decryptionError = '';

		try {
			const url = `/api/get/${retrieveId.trim()}` + 
				(retrievePassword.trim() ? `?pw=${encodeURIComponent(retrievePassword.trim())}` : '');
			
			const res = await fetch(url);
			const data = await res.json();

			if (data.status === 'success') {
				retrievedPaste = {
					content: data.content,
					filename: data.filename
				};
				// Successful retrieval, reset password field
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

	// --- Action: Download Paste Content as File ---
	function downloadPasteFile() {
		if (!retrievedPaste) return;
		const blob = new Blob([retrievedPaste.content], { type: 'text/plain;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = retrievedPaste.filename || `paste_${retrieveId}.txt`;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}

	onMount(() => {
		// Handle direct viewing from URL query param: e.g. /view?id=abc12345
		const idParam = page.url.searchParams.get('id') || page.url.searchParams.get('view') || page.url.searchParams.get('p');
		if (idParam) {
			retrieveId = idParam;
			// Small delay to ensure UI updates before sending request
			setTimeout(() => {
				handleRetrievePaste();
			}, 100);
		}
	});
</script>

<svelte:head>
	<title>{m.app_title()} - View Paste</title>
	<meta name="description" content="Retrieve and view a secure, ephemeral paste" />
</svelte:head>

<div class="relative min-h-screen flex flex-col justify-between px-4 py-3 z-10 select-none">
	<!-- Top Bar -->
	<header class="w-full max-w-3xl mx-auto flex items-center justify-between mb-3">
		<!-- Title -->
		<div class="flex items-center gap-3">
			<a href="/" class="text-xl md:text-2xl font-bold tracking-tight text-white font-mono-code select-none hover:text-zinc-200">
				{m.app_title().toUpperCase()}
			</a>
		</div>

		<!-- Actions and Language Switcher -->
		<div class="flex items-center gap-2">
			<!-- Link to Create page -->
			<a
				href="/"
				class="px-2.5 py-1 text-[10px] font-mono font-bold rounded cursor-pointer border border-zinc-800 bg-black text-zinc-400 hover:text-white"
			>
				NEW PASTE
			</a>
			
			<div class="glass-panel p-0.5 rounded flex items-center gap-0.5 border border-zinc-800 bg-black">
				<button
					onclick={() => setLocale('en')}
					class="px-2 py-0.5 text-[10px] font-mono font-bold rounded cursor-pointer transition-none {currentLocale === 'en' ? 'bg-zinc-900 text-white border border-zinc-800' : 'text-zinc-500 hover:text-zinc-300'}"
				>
					EN
				</button>
				<button
					onclick={() => setLocale('es')}
					class="px-2 py-0.5 text-[10px] font-mono font-bold rounded cursor-pointer transition-none {currentLocale === 'es' ? 'bg-zinc-900 text-white border border-zinc-800' : 'text-zinc-500 hover:text-zinc-300'}"
				>
					ES
				</button>
			</div>
		</div>
	</header>

	<!-- Main Board -->
	<main class="w-full max-w-3xl mx-auto flex-1 flex flex-col justify-center select-text">
		<!-- Compact Main Board -->
		<div class="glass-panel w-full rounded border border-zinc-800 bg-black overflow-hidden transition-none">
			<div class="p-3 md:p-4">
				{#if !retrievedPaste}
					<!-- GET FORM -->
					<form onsubmit={handleRetrievePaste} class="space-y-4">
						<div>
							<label for="retrieveId" class="block text-[11px] font-mono tracking-wider uppercase text-zinc-400 mb-1.5 font-bold select-none">
								{m.view_paste_id()}
							</label>
							<div class="flex gap-2">
								<input
									id="retrieveId"
									type="text"
									bind:value={retrieveId}
									required
									placeholder="e.g. abc12345"
									class="flex-1 bg-black border border-zinc-800 rounded px-3 py-2 text-sm font-mono text-white placeholder-zinc-700 focus:border-zinc-500 outline-none transition-none"
								/>
								<button
									type="submit"
									disabled={!retrieveId.trim() || isRetrieving}
									class="px-4 bg-white hover:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none text-black rounded text-xs font-mono font-bold uppercase tracking-wider cursor-pointer transition-none border border-white"
								>
									{#if isRetrieving && !decryptionRequired}
										<span class="w-3.5 h-3.5 border-2 border-black/35 border-t-black rounded-full animate-spin block"></span>
									{:else}
										<span>Retrieve</span>
									{/if}
								</button>
							</div>
						</div>

						<!-- Decryption Portal prompt (if 401/403) -->
						{#if decryptionRequired}
							<div class="p-4 bg-zinc-950 border border-zinc-800 rounded space-y-3">
								<div class="flex items-center gap-2">
									<h4 class="text-xs font-bold text-white font-mono select-none">
										{m.pw_required_title()}
									</h4>
								</div>
								<p class="text-xs text-zinc-400 tracking-wide select-none">
									{m.pw_required_desc()}
								</p>
								<div class="flex gap-2">
									<input
										type="password"
										bind:value={retrievePassword}
										placeholder={m.pw_placeholder()}
										class="flex-1 bg-black border border-zinc-850 rounded px-2.5 py-1.5 text-xs font-mono text-white placeholder-zinc-700 focus:border-zinc-500 outline-none transition-none"
									/>
									<button
										onclick={() => handleRetrievePaste()}
										disabled={!retrievePassword.trim() || isRetrieving}
										class="px-3 py-1.5 bg-white hover:bg-zinc-200 text-black rounded text-xs font-mono font-bold uppercase cursor-pointer transition-none border border-white"
									>
										{isRetrieving ? '...' : m.btn_decrypt()}
									</button>
								</div>
								{#if decryptionError}
									<div class="text-[11px] font-mono text-rose-400">
										Error: {decryptionError}
									</div>
								{/if}
							</div>
						{/if}

						<!-- Error Banner -->
						{#if retrieveError}
							<div class="p-3 bg-red-950/35 border border-red-900/35 rounded text-red-350 text-xs font-mono flex items-center gap-2">
								<span>Error:</span>
								<span>{retrieveError}</span>
							</div>
						{/if}
					</form>
				{:else}
					<!-- PASTE CONTENT DISPLAY VIEWER -->
					<div class="space-y-3">
						<!-- Meta details bar -->
						<div class="flex items-center justify-between bg-zinc-950 border border-zinc-800 px-3 py-2 rounded select-none">
							<div class="flex items-center gap-2">
								<span class="text-xs font-mono px-2 py-0.5 bg-zinc-900 border border-zinc-700 text-white rounded font-bold select-none">
									ID: {retrieveId}
								</span>
								{#if retrievedPaste.filename}
									<span class="text-xs font-mono text-zinc-300 font-semibold max-w-[200px] truncate">
										File: {retrievedPaste.filename}
									</span>
								{/if}
							</div>
							
							<div class="flex items-center gap-1.5">
								<!-- Download Button -->
								<button
									onclick={downloadPasteFile}
									title="Download File"
									class="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 text-white border border-zinc-700 rounded text-xs font-mono font-bold transition-none cursor-pointer flex items-center gap-1"
								>
									Download
								</button>
								<!-- Clear Button -->
								<button
									onclick={() => { retrievedPaste = null; retrieveId = ''; retrievePassword = ''; }}
									class="p-1 bg-zinc-900 hover:bg-red-950 hover:text-red-400 text-zinc-400 border border-zinc-700 rounded text-xs font-mono cursor-pointer"
								>
									✕
								</button>
							</div>
						</div>

						<!-- Display Content Area with gutter line numbers -->
						<div class="flex font-mono-code text-sm max-h-[350px] md:max-h-[420px] rounded border border-zinc-800 bg-black overflow-auto">
							<!-- Line Numbers -->
							<div class="bg-zinc-950 text-zinc-650 px-2 py-3 text-right select-none border-r border-zinc-900 min-w-[2.75rem] text-[11px] leading-5 font-semibold select-none">
								{#each Array(retrievedLinesCount) as _, i}
									<div class="h-5">{i + 1}</div>
								{/each}
							</div>
							<!-- Raw text display -->
							<pre class="flex-1 text-white p-3 font-mono-code text-[12px] leading-5 select-text overflow-x-auto whitespace-pre">{retrievedPaste.content}</pre>
						</div>
					</div>
				{/if}
			</div>
		</div>
	</main>



	<!-- Footer branding -->
	<footer class="w-full max-w-3xl mx-auto mt-4 flex flex-col sm:flex-row items-center justify-between border-t border-zinc-900 pt-3 text-[9px] text-zinc-650 font-mono tracking-widest uppercase select-none gap-2">
		<div class="flex items-center gap-3">
			<span>© 2026 ZIGBIN LABS</span>
			<a href="https://jhoan.dev/" target="_blank" rel="noopener noreferrer" class="text-zinc-500 hover:text-white transition-none">PORTFOLIO</a>
			<a href="https://github.com/jhovadev/zigbin" target="_blank" rel="noopener noreferrer" class="text-zinc-500 hover:text-white transition-none">BACKEND</a>
			<a href="https://github.com/jhovadev/Zigbin-client" target="_blank" rel="noopener noreferrer" class="text-zinc-500 hover:text-white transition-none">FRONTEND</a>
		</div>
		<div class="flex items-center gap-1 select-none text-zinc-500">
			<span>MADE WITH</span>
			<span>SVELTE 5 & ZIG</span>
		</div>
	</footer>
</div>

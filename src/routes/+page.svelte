<script lang="ts">
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	// --- App State ---
	let isPasting = $state(false);
	let createdPaste = $state<any>(null);
	let pasteCopied = $state(false);
	let pasteError = $state('');

	// --- Form State: New Paste ---
	let content = $state('');
	let filename = $state('');
	let password = $state('');
	let expiresIn = $state('86400000'); // Default: 24 Hours in ms
	let delayAvailable = $state('0'); // Default: Immediate in ms

	// --- Derived States ---
	const linesCount = $derived(content.split('\n').length);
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

	// --- Action: Create Paste ---
	async function handleCreatePaste(e: Event) {
		e.preventDefault();
		if (!content.trim() || isPasting) return;

		isPasting = true;
		pasteError = '';
		createdPaste = null;

		const expiryVal = expiresIn === '0' ? null : Number(expiresIn);
		const delayVal = delayAvailable === '0' ? 0 : Number(delayAvailable);
		const availableAtVal = delayVal > 0 ? Date.now() + delayVal : null;

		try {
			const res = await fetch('/api/create', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					content,
					filename: filename.trim() || null,
					password: password.trim() || null,
					expires_in: expiryVal,
					available_at: availableAtVal
				})
			});

			const data = await res.json();

			if (res.status === 201 && data.status === 'created') {
				createdPaste = data;
				// Reset editor
				content = '';
				filename = '';
				password = '';
				expiresIn = '86400000';
				delayAvailable = '0';
			} else {
				pasteError = data.message || 'Failed to create paste';
			}
		} catch (err: any) {
			pasteError = err.message || 'Connection lost';
		} finally {
			isPasting = false;
		}
	}

	// --- Action: Copy Link ---
	function copyPasteLink(id: string) {
		const url = `${window.location.origin}/view?id=${id}`;
		navigator.clipboard.writeText(url);
		pasteCopied = true;
		setTimeout(() => {
			pasteCopied = false;
		}, 2000);
	}

	// --- Action: Start Another Paste ---
	function resetCreatedPasteState() {
		createdPaste = null;
		pasteError = '';
	}
</script>

<svelte:head>
	<title>{m.app_title()} - Secure Ephemeral Pastebin</title>
	<meta name="description" content="A beautiful, secure, and ephemeral pastebin powered by Svelte 5 and Zig" />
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
			<!-- Link to View page -->
			<a
				href="/view"
				class="px-2.5 py-1 text-[10px] font-mono font-bold rounded cursor-pointer border border-zinc-800 bg-black text-zinc-400 hover:text-white"
			>
				RETRIEVE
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
				{#if !createdPaste}
					<form onsubmit={handleCreatePaste} class="space-y-4">
						<!-- Custom Editor Area with Line gutter -->
						<div class="flex flex-col">
							<div class="flex font-mono-code text-sm min-h-[200px] md:min-h-[240px] rounded border border-zinc-800 bg-black overflow-hidden focus-within:border-zinc-500 transition-none">
								<!-- Line Numbers Gutter -->
								<div class="bg-zinc-950 text-zinc-650 px-2 py-3 text-right select-none border-r border-zinc-900 min-w-[2.75rem] text-[11px] leading-5 font-semibold select-none">
									{#each Array(Math.max(1, linesCount)) as _, i}
										<div class="h-5">{i + 1}</div>
									{/each}
								</div>
								<!-- Code Text Box -->
								<textarea
									bind:value={content}
									required
									placeholder={m.paste_placeholder()}
									class="flex-1 bg-transparent text-white p-3 outline-none border-none resize-none font-mono-code text-[12px] leading-5 placeholder-zinc-700 focus:ring-0 focus:outline-none min-h-full"
								></textarea>
							</div>
						</div>

						<!-- Custom metadata inputs in a sleek responsive layout -->
						<div class="grid grid-cols-1 md:grid-cols-2 gap-3">
							<!-- Left Column -->
							<div class="space-y-3">
								<!-- Filename Input -->
								<div>
									<label for="filename" class="block text-[11px] font-mono tracking-wider uppercase text-zinc-400 mb-1 font-bold">
										{m.label_filename()}
									</label>
									<input
										id="filename"
										type="text"
										bind:value={filename}
										placeholder="config.json, readme.md, etc."
										class="w-full bg-black border border-zinc-800 rounded px-3 py-1.5 text-xs font-mono text-white placeholder-zinc-700 focus:border-zinc-500 outline-none transition-none"
									/>
								</div>

								<!-- Password Protection Input -->
								<div>
									<label for="password" class="block text-[11px] font-mono tracking-wider uppercase text-zinc-400 mb-1 font-bold">
										{m.label_password()}
									</label>
									<input
										id="password"
										type="password"
										bind:value={password}
										placeholder="••••••••••••"
										class="w-full bg-black border border-zinc-800 rounded px-3 py-1.5 text-xs font-mono text-white placeholder-zinc-700 focus:border-zinc-500 outline-none transition-none"
									/>
								</div>
							</div>

							<!-- Right Column -->
							<div class="space-y-3">
								<!-- Expiration Select Dropdown -->
								<div>
									<label for="expiresIn" class="block text-[11px] font-mono tracking-wider uppercase text-zinc-400 mb-1 font-bold">
										{m.label_expires()}
									</label>
									<select
										id="expiresIn"
										bind:value={expiresIn}
										class="w-full bg-black border border-zinc-800 rounded px-3 py-1.5 text-xs font-mono text-white focus:border-zinc-500 outline-none transition-none cursor-pointer"
									>
										<option value="600000">{m.expires_10m()}</option>
										<option value="3600000">{m.expires_1h()}</option>
										<option value="86400000">{m.expires_1d()}</option>
										<option value="604800000">{m.expires_1w()}</option>
										<option value="0">{m.expires_never()}</option>
									</select>
								</div>

								<!-- Availability Delay Select Dropdown -->
								<div>
									<label for="delayAvailable" class="block text-[11px] font-mono tracking-wider uppercase text-zinc-400 mb-1 font-bold">
										{m.label_delay()}
									</label>
									<select
										id="delayAvailable"
										bind:value={delayAvailable}
										class="w-full bg-black border border-zinc-800 rounded px-3 py-1.5 text-xs font-mono text-white focus:border-zinc-500 outline-none transition-none cursor-pointer"
									>
										<option value="0">{m.delay_none()}</option>
										<option value="300000">{m.delay_5m()}</option>
										<option value="1800000">{m.delay_30m()}</option>
										<option value="3600000">{m.delay_1h()}</option>
									</select>
								</div>
							</div>
						</div>

						<!-- Error Banner -->
						{#if pasteError}
							<div class="p-3 bg-red-950/40 border border-red-900/35 rounded text-red-300 text-xs font-mono flex items-center gap-2">
								<span>Error:</span>
								<span>{pasteError}</span>
							</div>
						{/if}

						<!-- Paste Action Button -->
						<button
							type="submit"
							disabled={!content.trim() || isPasting}
							class="w-full bg-white hover:bg-zinc-200 text-black font-mono font-bold tracking-widest uppercase text-xs py-2 px-4 rounded border border-white disabled:opacity-30 disabled:pointer-events-none cursor-pointer text-center flex items-center justify-center gap-2 transition-none"
						>
							{#if isPasting}
								<span class="w-3.5 h-3.5 border-2 border-black/35 border-t-black rounded-full animate-spin"></span>
								<span>{m.btn_pasting()}</span>
							{:else}
								<span>{m.btn_paste()}</span>
							{/if}
						</button>
					</form>
				{:else}
					<!-- SUCCESS RESPONSE PANEL -->
					<div class="space-y-4 py-2">
						<div class="text-center space-y-1">
							<div class="w-10 h-10 bg-emerald-950 border border-emerald-500 rounded-full flex items-center justify-center mx-auto mb-1 text-emerald-400 text-xl font-bold">
								OK
							</div>
							<h3 class="text-sm font-bold text-emerald-400">{m.paste_success()}</h3>
						</div>

						<div class="glass-panel p-4 rounded border border-zinc-800 space-y-3 bg-black">
							<!-- ID and Filename Info -->
							<div class="grid grid-cols-2 gap-3 text-xs font-mono select-none">
								<div>
									<span class="text-zinc-500 block uppercase mb-0.5">{m.paste_id()}</span>
									<span class="text-white font-bold tracking-wider">{createdPaste.id}</span>
								</div>
								{#if createdPaste.filename}
									<div>
										<span class="text-zinc-500 block uppercase mb-0.5">{m.label_filename().split(' ')[0]}</span>
										<span class="text-white font-bold">{createdPaste.filename}</span>
									</div>
								{/if}
								{#if createdPaste.expires_at}
									<div>
										<span class="text-zinc-500 block uppercase mb-0.5">{m.expires_at()}</span>
										<span class="text-zinc-300 font-medium">{formatTimestamp(createdPaste.expires_at)}</span>
									</div>
								{/if}
								{#if createdPaste.available_at}
									<div>
										<span class="text-zinc-500 block uppercase mb-0.5">{m.available_at()}</span>
										<span class="text-zinc-300 font-medium">{formatTimestamp(createdPaste.available_at)}</span>
									</div>
								{/if}
							</div>

							<!-- Share Link Input Box -->
							<div class="pt-1">
								<span class="block text-[10px] font-mono uppercase text-zinc-500 mb-1 select-none">
									Shareable Link
								</span>
								<div class="flex gap-1.5">
									<input
										readonly
										type="text"
										value={`${window.location.origin}/view?id=${createdPaste.id}`}
										class="flex-1 bg-black border border-zinc-800 rounded px-2.5 py-1.5 text-xs font-mono text-zinc-300 outline-none focus:border-zinc-700"
									/>
									<button
										onclick={() => copyPasteLink(createdPaste.id)}
										class="px-3 py-1.5 bg-white hover:bg-zinc-200 text-black rounded text-xs font-mono font-bold tracking-wider cursor-pointer select-none transition-none"
									>
										{pasteCopied ? m.btn_copied() : m.btn_copy_link()}
									</button>
								</div>
							</div>
						</div>

						<!-- Action triggers -->
						<button
							onclick={resetCreatedPasteState}
							class="w-full bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 text-white py-2 rounded text-xs font-mono font-bold uppercase tracking-wider cursor-pointer text-center transition-none"
						>
							{m.btn_create_another()}
						</button>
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

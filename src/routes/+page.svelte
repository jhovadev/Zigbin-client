<script lang="ts">
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale, setLocale } from '$lib/paraglide/runtime';

	const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GiB
	const CHUNK_THRESHOLD = 400 * 1024; // 400 KiB (safe under Nginx 1MB / SvelteKit 512KB / Vercel 4.5MB)

	// --- App State ---
	let isUploading = $state(false);
	let uploadProgress = $state(0);
	let createdPaste = $state<{
		id: string;
		filename: string | null;
		size_bytes: number;
		protected: boolean;
		created_at: number;
		available_at: number | null;
		expires_at: number;
	} | null>(null);
	let pasteCopied = $state(false);
	let pasteError = $state('');
	let isDragging = $state(false);

	// --- Form State ---
	let content = $state('');
	let selectedFile = $state<File | null>(null);
	let password = $state('');
	let showPassword = $state(false);
	let delayMs = $state('0'); // Delay strictly < 24h

	let fileInput: HTMLInputElement | undefined = $state();

	const currentLocale = $derived(getLocale());
	const canSubmit = $derived(
		!isUploading && (selectedFile !== null || content.length > 0)
	);
	const lineCount = $derived(content ? content.split('\n').length : 1);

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
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function attachFile(file: File | undefined) {
		if (!file) return;
		if (file.size > MAX_FILE_SIZE) {
			pasteError = 'File exceeds 5 GB limit';
			clearFile();
			return;
		}
		selectedFile = file;
		pasteError = '';
	}

	function handleFileSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		attachFile(input.files?.[0]);
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDragging = false;
		attachFile(e.dataTransfer?.files?.[0]);
	}

	function clearFile() {
		selectedFile = null;
		if (fileInput) fileInput.value = '';
	}

	async function handleCreate(e: Event) {
		e.preventDefault();
		if (!canSubmit) return;

		if (selectedFile && selectedFile.size > MAX_FILE_SIZE) {
			pasteError = 'File exceeds 5 GB limit';
			return;
		}

		isUploading = true;
		uploadProgress = 0;
		pasteError = '';
		createdPaste = null;

		const payload: Blob = selectedFile ?? new Blob([content], { type: 'text/plain; charset=utf-8' });
		if (payload.size > MAX_FILE_SIZE) {
			isUploading = false;
			pasteError = 'Payload exceeds 5 GB limit';
			return;
		}

		const headers: Record<string, string> = {
			'Content-Type': selectedFile
				? selectedFile.type || 'application/octet-stream'
				: 'text/plain; charset=utf-8'
		};
		if (selectedFile) headers['X-Filename'] = encodeURIComponent(selectedFile.name);
		if (password.trim()) headers['X-Password'] = password.trim();
		const delayNum = Number(delayMs);
		if (delayNum > 0) headers['X-Delay-Ms'] = String(delayNum);

		try {
			if (payload.size <= CHUNK_THRESHOLD) {
				const res = await fetch('/api/create', {
					method: 'POST',
					headers,
					body: payload
				});
				const data = await res.json();
				if (res.status === 201 && data.status === 'created') {
					uploadProgress = 100;
					createdPaste = data;
					content = '';
					clearFile();
					password = '';
					delayMs = '0';
				} else {
					pasteError = data.message || `Upload failed (${res.status})`;
				}
				return;
			}

			// Chunked upload for payloads > 400 KiB (bypasses proxy 1MB/4.5MB limits up to 5 GB)
			const initRes = await fetch('/api/create?action=init', {
				method: 'POST',
				headers
			});
			const initData = await initRes.json();
			if (!initRes.ok || !initData.id) {
				pasteError = initData.message || `Failed to initialize upload (${initRes.status})`;
				return;
			}

			const uploadId: string = initData.id;
			const chunkSize: number = initData.chunk_size || CHUNK_THRESHOLD;
			const totalChunks = Math.max(1, Math.ceil(payload.size / chunkSize));

			for (let i = 0; i < totalChunks; i++) {
				const start = i * chunkSize;
				const end = Math.min(start + chunkSize, payload.size);
				const slice = payload.slice(start, end);
				const isFinal = i === totalChunks - 1 ? '1' : '0';

				const chunkRes = await fetch(
					`/api/create?action=chunk&id=${encodeURIComponent(uploadId)}&index=${i}&final=${isFinal}`,
					{
						method: 'POST',
						headers: { 'Content-Type': 'application/octet-stream' },
						body: slice
					}
				);
				const chunkData = await chunkRes.json();

				if (!chunkRes.ok) {
					pasteError = chunkData.message || `Chunk ${i} failed (${chunkRes.status})`;
					return;
				}

				uploadProgress = Math.round(((i + 1) / totalChunks) * 100);

				if (isFinal === '1' && chunkData.status === 'created') {
					createdPaste = chunkData;
					content = '';
					clearFile();
					password = '';
					delayMs = '0';
				}
			}
		} catch (err: any) {
			pasteError = err.message || 'Connection lost';
		} finally {
			isUploading = false;
		}
	}

	function copyPasteLink(id: string) {
		const url = `${window.location.origin}/view?id=${id}`;
		navigator.clipboard.writeText(url);
		pasteCopied = true;
		setTimeout(() => {
			pasteCopied = false;
		}, 2000);
	}

	function resetState() {
		createdPaste = null;
		pasteError = '';
		uploadProgress = 0;
	}
</script>

<svelte:head>
	<title>{m.app_title()}</title>
	<meta name="description" content={m.app_subtitle()} />
</svelte:head>

<div class="kb-shell justify-center">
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
			<a href="/view" class="kb-btn-secondary">
				{m.view_tab()}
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

	<main class="kb-container">
		<div class="kb-panel p-4 sm:p-5">
			{#if !createdPaste}
				<form onsubmit={handleCreate} class="space-y-4">
					<div
						role="region"
						aria-label="Paste or file dropzone"
						ondragover={(e) => {
							e.preventDefault();
							isDragging = true;
						}}
						ondragleave={() => (isDragging = false)}
						ondrop={handleDrop}
						class="rounded-[var(--radius-sm)] overflow-hidden"
						style="background: var(--bg); border: 1px solid {isDragging ? 'var(--accent)' : 'var(--border)'};"
					>
						{#if selectedFile}
							<div class="p-6 flex items-center justify-between gap-4">
								<div class="min-w-0">
									<div class="text-sm font-medium kb-mono truncate" style="color: var(--ink);">
										{selectedFile.name}
									</div>
									<div class="text-xs kb-mono mt-1" style="color: var(--ink-muted);">
										{formatBytes(selectedFile.size)}
									</div>
								</div>
								<button
									type="button"
									onclick={clearFile}
									class="kb-btn-secondary shrink-0"
								>
									Remove
								</button>
							</div>
						{:else}
							<div class="flex min-h-[220px] sm:min-h-[260px]">
								<div
									aria-hidden="true"
									class="py-3 px-2.5 text-right select-none kb-mono text-xs leading-5 shrink-0"
									style="background: var(--surface); color: var(--ink-subtle); border-right: 1px solid var(--border); min-width: 2.75rem;"
								>
									{#each Array(Math.min(Math.max(1, lineCount), 200)) as _, i}
										<div class="h-5">{i + 1}</div>
									{/each}
								</div>
								<textarea
									bind:value={content}
									placeholder={m.paste_placeholder()}
									class="flex-1 bg-transparent p-3 outline-none border-none resize-none kb-mono text-[13px] leading-5 min-h-full"
									style="color: var(--ink);"
								></textarea>
							</div>
						{/if}

						<div
							class="px-3 py-2 flex items-center justify-between gap-3 text-xs"
							style="background: var(--surface); border-top: 1px solid var(--border); color: var(--ink-subtle);"
						>
							<span class="kb-mono">max 5 GB</span>
							<label class="kb-btn-secondary cursor-pointer">
								<input
									bind:this={fileInput}
									type="file"
									onchange={handleFileSelect}
									class="sr-only"
								/>
								<span>{selectedFile ? 'Replace file' : 'Attach file'}</span>
							</label>
						</div>
					</div>

					<div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
						<div>
							<label for="password" class="kb-label">
								{m.label_password()}
							</label>
							<div class="flex gap-1.5">
								<input
									id="password"
									type={showPassword ? 'text' : 'password'}
									bind:value={password}
									autocomplete="new-password"
									placeholder="••••••••"
									class="kb-input flex-1"
								/>
								<button
									type="button"
									onclick={() => (showPassword = !showPassword)}
									class="kb-btn-secondary shrink-0"
									aria-label={showPassword ? 'Hide password' : 'Show password'}
								>
									{showPassword ? 'Hide' : 'Show'}
								</button>
							</div>
						</div>

						<div>
							<label for="delayMs" class="kb-label">
								{m.label_delay()}
							</label>
							<select
								id="delayMs"
								bind:value={delayMs}
								class="kb-input cursor-pointer"
							>
								<option value="0">{m.delay_none()}</option>
								<option value="300000">{m.delay_5m()}</option>
								<option value="1800000">{m.delay_30m()}</option>
								<option value="3600000">{m.delay_1h()}</option>
								<option value="21600000">{m.delay_6h()}</option>
								<option value="43200000">{m.delay_12h()}</option>
							</select>
						</div>
					</div>

					{#if isUploading}
						<div class="space-y-1.5">
							<div
								class="w-full h-1.5 rounded-full overflow-hidden"
								style="background: var(--bg); border: 1px solid var(--border);"
							>
								<div
									class="h-full"
									style="background: var(--accent); transform-origin: left; transform: scaleX({uploadProgress / 100});"
								></div>
							</div>
							<div class="text-xs kb-mono text-right" style="color: var(--ink-muted);">
								{uploadProgress}%
							</div>
						</div>
					{/if}

					{#if pasteError}
						<div class="kb-error" role="alert">
							{pasteError}
						</div>
					{/if}

					<button type="submit" disabled={!canSubmit} class="kb-btn-primary w-full">
						{isUploading ? m.btn_pasting() : m.btn_paste()}
					</button>
				</form>
			{:else}
				<div class="space-y-4">
					<div class="kb-ok flex items-center justify-between gap-3">
						<span class="font-medium">{m.paste_success()}</span>
						<span class="kb-mono text-xs">{formatBytes(createdPaste.size_bytes)}</span>
					</div>

					<div class="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
						<div>
							<span class="block mb-0.5" style="color: var(--ink-subtle);">{m.paste_id()}</span>
							<span class="kb-mono font-semibold" style="color: var(--ink);">{createdPaste.id}</span>
						</div>
						<div>
							<span class="block mb-0.5" style="color: var(--ink-subtle);">{m.expires_at()}</span>
							<span class="kb-mono" style="color: var(--ink-muted);">
								{formatTimestamp(createdPaste.expires_at)}
							</span>
						</div>
						{#if createdPaste.available_at}
							<div>
								<span class="block mb-0.5" style="color: var(--ink-subtle);">{m.available_at()}</span>
								<span class="kb-mono" style="color: var(--ink-muted);">
									{formatTimestamp(createdPaste.available_at)}
								</span>
							</div>
						{/if}
						{#if createdPaste.filename}
							<div class="col-span-2 sm:col-span-3">
								<span class="block mb-0.5" style="color: var(--ink-subtle);">{m.label_filename()}</span>
								<span class="kb-mono break-all" style="color: var(--ink);">
									{createdPaste.filename}
								</span>
							</div>
						{/if}
					</div>

					<div class="flex gap-2">
						<input
							readonly
							type="text"
							aria-label="Shareable link"
							value={`${window.location.origin}/view?id=${createdPaste.id}`}
							class="kb-input flex-1"
						/>
						<button
							type="button"
							onclick={() => copyPasteLink(createdPaste!.id)}
							class="kb-btn-primary shrink-0"
						>
							{pasteCopied ? m.btn_copied() : m.btn_copy_link()}
						</button>
					</div>

					<button type="button" onclick={resetState} class="kb-btn-secondary w-full py-2">
						{m.btn_create_another()}
					</button>
				</div>
			{/if}
		</div>
	</main>
</div>

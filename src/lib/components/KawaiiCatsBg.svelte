<script lang="ts">
	import { onMount } from 'svelte';

	// Decorative kawaii cat images (served via local proxy for caching).
	const cats = [
		{ key: 'peek', className: 'kb-cat kb-cat-a', label: 'cute cat', w: 420, h: 560 },
		{ key: 'tag', className: 'kb-cat kb-cat-b', label: 'meow', w: 360, h: 260 }
	];

	let failed = $state<Record<string, boolean>>({});
	let ready = $state(false);

	onMount(() => {
		// Defer decorative image loading so main UI paints first.
		const id = setTimeout(() => {
			ready = true;
		}, 120);
		return () => clearTimeout(id);
	});

	function srcFor(key: string) {
		return `/api/cat?k=${encodeURIComponent(key)}`;
	}
</script>

<div aria-hidden="true" class="kb-bg-layer">
	<div class="kb-bg-dither"></div>
	<div class="kb-bg-scanlines"></div>

	{#if ready}
		{#each cats as cat (cat.key)}
			{#if !failed[cat.key]}
				<figure class={cat.className}>
					<div class="kb-cat-frame">
						<img
							src={srcFor(cat.key)}
							alt=""
							loading="lazy"
							decoding="async"
							fetchpriority="low"
							width={cat.w}
							height={cat.h}
							onerror={() => (failed[cat.key] = true)}
							class="kb-cat-img"
						/>
					</div>
					<figcaption class="kb-cat-cap">⌗ {cat.label}</figcaption>
				</figure>
			{/if}
		{/each}
	{/if}

	<pre class="kb-ascii-float"> /\_/\ 
( o.o )  &lt; 24h
 &gt; ^ &lt;</pre>
</div>

<style>
	.kb-bg-layer {
		position: fixed;
		inset: 0;
		pointer-events: none;
		z-index: 0;
		overflow: clip;
	}

	.kb-bg-dither {
		position: absolute;
		inset: 0;
		background-image:
			radial-gradient(circle at 1px 1px, var(--bg-dot) 1px, transparent 1px),
			linear-gradient(45deg, rgba(255, 158, 207, 0.025) 25%, transparent 25%, transparent 75%, rgba(255, 158, 207, 0.025) 75%);
		background-size: 6px 6px, 8px 8px;
		opacity: 0.9;
	}

	.kb-bg-scanlines {
		position: absolute;
		inset: 0;
		background: repeating-linear-gradient(
			0deg,
			rgba(0, 0, 0, 0) 0px,
			rgba(0, 0, 0, 0) 2px,
			rgba(0, 0, 0, 0.08) 2px,
			rgba(0, 0, 0, 0.08) 4px
		);
		opacity: 0.35;
	}

	.kb-cat {
		position: absolute;
		margin: 0;
		padding: 0.35rem;
		background: rgba(17, 19, 15, 0.72);
		border: 1px solid var(--border);
		box-shadow: 3px 3px 0 rgba(0, 0, 0, 0.55);
		backdrop-filter: blur(1px);
	}

	.kb-cat-frame {
		border: 1px solid var(--border);
		background: #0a0c09;
		overflow: hidden;
	}

	.kb-cat-img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		filter: grayscale(100%) contrast(145%) brightness(0.82);
		mix-blend-mode: screen;
		opacity: 0.72;
		image-rendering: pixelated;
	}

	.kb-cat-cap {
		margin-top: 0.25rem;
		font-family: var(--font-mono);
		font-size: 0.58rem;
		color: var(--ink-subtle);
		letter-spacing: 0.02em;
	}

	.kb-cat-a { top: 0.75rem; right: 0.75rem; width: min(22vw, 210px); }
	.kb-cat-a .kb-cat-frame { aspect-ratio: 4 / 5; }
	.kb-cat-b { left: 0.75rem; bottom: 0.75rem; width: min(20vw, 180px); }
	.kb-cat-b .kb-cat-frame { aspect-ratio: 4 / 3; }

	.kb-ascii-float {
		position: absolute;
		right: 1rem;
		bottom: 1rem;
		margin: 0;
		font-family: var(--font-mono);
		font-size: 0.7rem;
		line-height: 1.2;
		color: var(--accent);
		opacity: 0.28;
		white-space: pre;
	}

	@media (max-width: 900px) {
		.kb-cat-a { width: 120px; opacity: 0.7; }
		.kb-cat-b { width: 120px; opacity: 0.7; }
	}
	@media (max-width: 640px) {
		.kb-cat-a, .kb-cat-b { display: none; }
		.kb-ascii-float { opacity: 0.2; }
	}
</style>

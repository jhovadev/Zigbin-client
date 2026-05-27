<script lang="ts">
	import { onMount } from 'svelte';
	import { spring } from 'svelte/motion';

	// Svelte 5 Spring to track the mouse coordinates with smooth physics
	const mouse = spring(
		{ x: 0, y: 0 },
		{
			stiffness: 0.03,
			damping: 0.15
		}
	);

	let canvas: HTMLCanvasElement;
	let innerWidth = $state(1920);
	let innerHeight = $state(1080);

	interface Particle {
		x: number;
		y: number;
		vx: number;
		vy: number;
		radius: number;
		color: string;
		baseColor: string;
	}

	let particles: Particle[] = [];
	const particleCount = 75;
	const maxConnectionDistance = 140;

	function initParticles(w: number, h: number) {
		particles = [];
		const colors = [
			'rgba(99, 102, 241, ', // Indigo
			'rgba(168, 85, 247, ', // Purple
			'rgba(6, 182, 212, ', // Cyan
			'rgba(236, 72, 153, ' // Pink
		];
		for (let i = 0; i < particleCount; i++) {
			const base = colors[Math.floor(Math.random() * colors.length)];
			particles.push({
				x: Math.random() * w,
				y: Math.random() * h,
				vx: (Math.random() - 0.5) * 0.6,
				vy: (Math.random() - 0.5) * 0.6,
				radius: Math.random() * 2 + 1,
				baseColor: base,
				color: base + '0.45)'
			});
		}
	}

	function handleMouseMove(e: MouseEvent) {
		mouse.set({ x: e.clientX, y: e.clientY });
	}

	onMount(() => {
		const ctx = canvas.getContext('2d')!;
		let animId: number;

		const resize = () => {
			canvas.width = window.innerWidth;
			canvas.height = window.innerHeight;
			initParticles(canvas.width, canvas.height);
		};

		window.addEventListener('resize', resize);
		resize();

		// Set initial mouse spring to center of the screen
		mouse.set({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

		const animate = () => {
			ctx.clearRect(0, 0, canvas.width, canvas.height);

			const w = canvas.width;
			const h = canvas.height;
			const currentMouse = $mouse;

			// 1. Draw glowing mouse radial aura
			const gradient = ctx.createRadialGradient(
				currentMouse.x,
				currentMouse.y,
				0,
				currentMouse.x,
				currentMouse.y,
				300
			);
			gradient.addColorStop(0, 'rgba(99, 102, 241, 0.08)');
			gradient.addColorStop(0.5, 'rgba(168, 85, 247, 0.03)');
			gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
			ctx.fillStyle = gradient;
			ctx.fillRect(0, 0, w, h);

			// 2. Draw subtle background coordinate grid that shifts based on mouse spring
			ctx.strokeStyle = 'rgba(255, 255, 255, 0.015)';
			ctx.lineWidth = 1;
			const gridSize = 80;
			const xShift = (currentMouse.x - w / 2) * 0.04;
			const yShift = (currentMouse.y - h / 2) * 0.04;

			for (let x = xShift % gridSize; x < w; x += gridSize) {
				ctx.beginPath();
				ctx.moveTo(x, 0);
				ctx.lineTo(x, h);
				ctx.stroke();
			}
			for (let y = yShift % gridSize; y < h; y += gridSize) {
				ctx.beginPath();
				ctx.moveTo(0, y);
				ctx.lineTo(w, y);
				ctx.stroke();
			}

			// 3. Update and draw particles
			for (let i = 0; i < particles.length; i++) {
				const p = particles[i];

				// Apply physics (drift)
				p.x += p.vx;
				p.y += p.vy;

				// Bounce off edges
				if (p.x < 0 || p.x > w) p.vx *= -1;
				if (p.y < 0 || p.y > h) p.vy *= -1;

				// Constraint coordinates to canvas limits
				p.x = Math.max(0, Math.min(w, p.x));
				p.y = Math.max(0, Math.min(h, p.y));

				// Check proximity to mouse
				const dxMouse = p.x - currentMouse.x;
				const dyMouse = p.y - currentMouse.y;
				const distMouse = Math.sqrt(dxMouse * dxMouse + dyMouse * dyMouse);

				// Mouse attraction effect
				if (distMouse < 200) {
					const force = (200 - distMouse) / 2000;
					p.vx += (dxMouse / distMouse) * force * -0.2;
					p.vy += (dyMouse / distMouse) * force * -0.2;

					// Clamp velocity to prevent too fast particles
					const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
					if (speed > 1.5) {
						p.vx = (p.vx / speed) * 1.5;
						p.vy = (p.vy / speed) * 1.5;
					}
				}

				// Draw particle
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
				ctx.fillStyle = distMouse < 150 ? p.baseColor + '0.75)' : p.color;
				ctx.fill();

				// Connecting lines between particles
				for (let j = i + 1; j < particles.length; j++) {
					const p2 = particles[j];
					const dx = p.x - p2.x;
					const dy = p.y - p2.y;
					const dist = Math.sqrt(dx * dx + dy * dy);

					if (dist < maxConnectionDistance) {
						// Double-check if close to mouse for brighter lines
						const alpha = (1 - dist / maxConnectionDistance) * 0.15;
						const isNearMouse = distMouse < 150 && Math.sqrt((p2.x - currentMouse.x) ** 2 + (p2.y - currentMouse.y) ** 2) < 150;
						
						ctx.beginPath();
						ctx.moveTo(p.x, p.y);
						ctx.lineTo(p2.x, p2.y);
						ctx.strokeStyle = isNearMouse 
							? `rgba(168, 85, 247, ${alpha * 2.5})` 
							: `rgba(99, 102, 241, ${alpha})`;
						ctx.lineWidth = isNearMouse ? 1.5 : 0.8;
						ctx.stroke();
					}
				}
			}

			animId = requestAnimationFrame(animate);
		};

		animate();

		return () => {
			window.removeEventListener('resize', resize);
			cancelAnimationFrame(animId);
		};
	});
</script>

<svelte:window bind:innerWidth bind:innerHeight onmousemove={handleMouseMove} />

<div class="fixed inset-0 -z-55 bg-[#030712] overflow-hidden pointer-events-none">
	<!-- Deep radial vignette to frame content -->
	<div
		class="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(17,24,39,0)_30%,rgba(3,7,18,0.9)_95%)] pointer-events-none"
	></div>
	<canvas bind:this={canvas} class="absolute inset-0 block w-full h-full opacity-60"></canvas>
</div>

<!-- Sci-Fi Corner Telemetry Info Overlay -->
<div
	class="fixed bottom-4 right-4 z-50 pointer-events-none font-mono text-[9px] text-gray-500/70 text-right uppercase tracking-widest hidden md:block select-none"
>
	<div class="flex items-center justify-end gap-1.5 mb-0.5">
		<span class="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-pulse"></span>
		<span>SYSTEM STATUS: NORMAL</span>
	</div>
	<div>COORDS: X: {Math.round($mouse.x)} | Y: {Math.round($mouse.y)}</div>
	<div>STIFF: 0.03 | DAMP: 0.15</div>
	<div>NODES: {particles.length} | W: {innerWidth}px</div>
</div>

import type { RequestHandler } from './$types';

const ALLOWED = new Map<string, string>([
	['hero', 'https://cataas.com/cat/gif/says/kawaiibin?fontColor=%23ff9ecf&fontSize=28&filter=mono&width=480&height=600'],
	['peek', 'https://cataas.com/cat/cute?width=420&height=560'],
	['tag', 'https://cataas.com/cat/says/meow?fontSize=40&fontColor=%23ff9ecf&width=360&height=260']
]);

export const GET: RequestHandler = async ({ url, fetch }) => {
	const key = url.searchParams.get('k') || 'peek';
	const target = ALLOWED.get(key);
	if (!target) return new Response('Not found', { status: 404 });

	try {
		const res = await fetch(target, {
			headers: {
				'accept': 'image/*,*/*;q=0.8',
				'user-agent': 'kawaiibin-image-proxy'
			}
		});

		if (!res.ok) {
			return new Response('Upstream image unavailable', {
				status: 502,
				headers: { 'cache-control': 'public, max-age=60' }
			});
		}

		const contentType = res.headers.get('content-type') || 'image/jpeg';
		const body = await res.arrayBuffer();
		return new Response(body, {
			status: 200,
			headers: {
				'content-type': contentType,
				'cache-control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
				'x-content-type-options': 'nosniff'
			}
		});
	} catch {
		return new Response('Upstream image unavailable', {
			status: 502,
			headers: { 'cache-control': 'public, max-age=60' }
		});
	}
};

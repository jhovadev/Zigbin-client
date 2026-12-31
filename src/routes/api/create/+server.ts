import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GiB

export const POST: RequestHandler = async ({ request, url }) => {
	const action = url.searchParams.get('action');
	const backendBase = env.BACKEND_URL || 'http://127.0.0.1:5882';

	const contentLengthStr = request.headers.get('content-length');
	if (contentLengthStr) {
		const contentLength = Number(contentLengthStr);
		if (Number.isFinite(contentLength) && contentLength > MAX_FILE_SIZE) {
			return json({ status: 'error', message: 'Payload exceeds 5 GB limit' }, { status: 413 });
		}
	}

	const headers: Record<string, string> = {
		'Content-Type': request.headers.get('content-type') || 'application/octet-stream'
	};

	const copyHeader = (name: string) => {
		const val = request.headers.get(name);
		if (val) headers[name] = val;
	};

	let targetUrl: string;
	let body: BodyInit | undefined;

	if (action === 'init') {
		targetUrl = `${backendBase}/p/upload/init`;
		copyHeader('x-filename');
		copyHeader('x-password');
		copyHeader('x-delay-ms');
		copyHeader('x-max-downloads');
		copyHeader('x-kind');
		headers['Content-Length'] = '0';
	} else if (action === 'chunk') {
		const id = url.searchParams.get('id') || '';
		const index = url.searchParams.get('index') || '';
		const isFinal = url.searchParams.get('final') || '0';
		if (!id || index === '') {
			return json({ status: 'error', message: 'Missing chunk parameters' }, { status: 400 });
		}
		targetUrl = `${backendBase}/p/upload/${encodeURIComponent(id)}/chunk`;
		headers['X-Chunk-Index'] = index;
		headers['X-Is-Final'] = isFinal;
		// Stream chunk body through (no full buffering).
		body = request.body ?? undefined;
		const len = request.headers.get('content-length');
		if (len) headers['Content-Length'] = len;
	} else {
		targetUrl = `${backendBase}/p`;
		copyHeader('x-filename');
		copyHeader('x-password');
		copyHeader('x-delay-ms');
		copyHeader('x-max-downloads');
		copyHeader('x-kind');
		// Stream body through to backend.
		body = request.body ?? undefined;
		const len = request.headers.get('content-length');
		if (len) headers['Content-Length'] = len;
	}

	try {
		const response = await fetch(targetUrl, {
			method: 'POST',
			headers,
			body,
			// @ts-ignore - duplex needed for streaming request bodies in Node/undici runtimes
			duplex: body ? 'half' : undefined
		});

		const rawText = await response.text();
		let parsed: any = null;
		try {
			parsed = JSON.parse(rawText);
		} catch {
			// non-JSON response
		}

		if (!response.ok) {
			console.error(`[api/create] ${action || 'direct'} -> ${response.status}: ${rawText}`);
			return json(
				{
					status: 'error',
					message: parsed?.message || rawText || `Backend error (${response.status})`
				},
				{ status: response.status }
			);
		}

		return json(parsed, { status: response.status });
	} catch (err: any) {
		console.error(`[api/create] ${action || 'direct'} proxy error:`, err);
		return json(
			{ status: 'error', message: err?.message || 'Backend connection failed' },
			{ status: 502 }
		);
	}
};

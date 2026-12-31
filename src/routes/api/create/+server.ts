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
	let bodyBuf: Buffer | undefined;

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

		const arr = await request.arrayBuffer();
		bodyBuf = Buffer.from(arr);
		headers['Content-Length'] = String(bodyBuf.length);
	} else {
		const arr = await request.arrayBuffer();
		if (arr.byteLength === 0) {
			return json({ status: 'error', message: 'Missing content' }, { status: 400 });
		}
		targetUrl = `${backendBase}/p`;
		copyHeader('x-filename');
		copyHeader('x-password');
		copyHeader('x-delay-ms');
		copyHeader('x-max-downloads');
		copyHeader('x-kind');
		bodyBuf = Buffer.from(arr);
		headers['Content-Length'] = String(bodyBuf.length);
	}

	try {
		const response = await fetch(targetUrl, {
			method: 'POST',
			headers,
			body: bodyBuf ? new Uint8Array(bodyBuf) : undefined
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
			{ status: 'error', message: err.message || 'Backend connection failed' },
			{ status: 502 }
		);
	}
};

import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GiB

function forwardStream(
	targetUrl: URL,
	headers: Record<string, string>,
	bodyStream: ReadableStream<Uint8Array> | null
): Promise<{ status: number; body: string }> {
	return new Promise((resolve, reject) => {
		const transport = targetUrl.protocol === 'https:' ? https : http;
		const req = transport.request(
			targetUrl,
			{ method: 'POST', headers },
			(res) => {
				const chunks: Buffer[] = [];
				res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
				res.on('end', () => {
					resolve({
						status: res.statusCode || 500,
						body: Buffer.concat(chunks).toString('utf8')
					});
				});
				res.on('error', reject);
			}
		);

		req.on('error', reject);

		if (bodyStream) {
			const nodeStream = Readable.fromWeb(bodyStream as any);
			nodeStream.on('error', (err) => req.destroy(err));
			nodeStream.pipe(req);
		} else {
			req.end();
		}
	});
}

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
	if (contentLengthStr) headers['Content-Length'] = contentLengthStr;

	const copyHeader = (name: string) => {
		const val = request.headers.get(name);
		if (val) headers[name] = val;
	};

	let targetUrl: URL;
	let bodyStream: ReadableStream<Uint8Array> | null = request.body;

	if (action === 'init') {
		targetUrl = new URL('/p/upload/init', backendBase);
		copyHeader('x-filename');
		copyHeader('x-password');
		copyHeader('x-delay-ms');
		headers['Content-Length'] = '0';
		bodyStream = null;
	} else if (action === 'chunk') {
		const id = url.searchParams.get('id') || '';
		const index = url.searchParams.get('index') || '';
		const isFinal = url.searchParams.get('final') || '0';
		if (!id || index === '') {
			return json({ status: 'error', message: 'Missing chunk parameters' }, { status: 400 });
		}
		targetUrl = new URL(`/p/upload/${encodeURIComponent(id)}/chunk`, backendBase);
		headers['X-Chunk-Index'] = index;
		headers['X-Is-Final'] = isFinal;
	} else {
		if (!request.body) {
			return json({ status: 'error', message: 'Missing content' }, { status: 400 });
		}
		targetUrl = new URL('/p', backendBase);
		copyHeader('x-filename');
		copyHeader('x-password');
		copyHeader('x-delay-ms');
	}

	try {
		const result = await forwardStream(targetUrl, headers, bodyStream);

		let parsed: any = null;
		try {
			parsed = JSON.parse(result.body);
		} catch {
			// non-JSON error from backend
		}

		if (result.status < 200 || result.status >= 300) {
			return json(
				{
					status: 'error',
					message: parsed?.message || result.body || 'Upload failed'
				},
				{ status: result.status }
			);
		}

		return json(parsed, { status: result.status });
	} catch (err: any) {
		console.error('Error in /api/create proxy:', err);
		return json(
			{ status: 'error', message: err.message || 'Internal server error' },
			{ status: 500 }
		);
	}
};

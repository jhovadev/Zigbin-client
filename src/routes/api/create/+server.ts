import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const MAX_FILE_SIZE = 5 * 1024 * 1024 * 1024; // 5 GiB

export const POST: RequestHandler = async ({ request }) => {
	if (!request.body) {
		return json({ status: 'error', message: 'Missing content' }, { status: 400 });
	}

	const contentLengthStr = request.headers.get('content-length');
	if (contentLengthStr) {
		const contentLength = Number(contentLengthStr);
		if (Number.isFinite(contentLength) && contentLength > MAX_FILE_SIZE) {
			return json({ status: 'error', message: 'Payload exceeds 5 GB limit' }, { status: 413 });
		}
	}

	const backendUrl = new URL('/p', env.BACKEND_URL || 'http://127.0.0.1:5882');
	const headers: Record<string, string> = {
		'Content-Type': request.headers.get('content-type') || 'application/octet-stream'
	};

	if (contentLengthStr) headers['Content-Length'] = contentLengthStr;
	const filename = request.headers.get('x-filename');
	if (filename) headers['X-Filename'] = filename;
	const password = request.headers.get('x-password');
	if (password) headers['X-Password'] = password;
	const delayMs = request.headers.get('x-delay-ms');
	if (delayMs) headers['X-Delay-Ms'] = delayMs;

	try {
		const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
			const transport = backendUrl.protocol === 'https:' ? https : http;
			const req = transport.request(
				backendUrl,
				{
					method: 'POST',
					headers
				},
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

			const nodeStream = Readable.fromWeb(request.body as any);
			nodeStream.on('error', (err) => {
				req.destroy(err);
			});
			nodeStream.pipe(req);
		});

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

		return json(parsed, { status: 201 });
	} catch (err: any) {
		console.error('Error creating paste in proxy:', err);
		return json(
			{ status: 'error', message: err.message || 'Internal server error' },
			{ status: 500 }
		);
	}
};

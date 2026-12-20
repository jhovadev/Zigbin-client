import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	try {
		if (!request.body) {
			return json({ status: 'error', message: 'Missing content' }, { status: 400 });
		}

		const headers: Record<string, string> = {
			'Content-Type': request.headers.get('content-type') || 'application/octet-stream'
		};

		const contentLength = request.headers.get('content-length');
		if (contentLength) headers['Content-Length'] = contentLength;

		const filename = request.headers.get('x-filename');
		if (filename) headers['X-Filename'] = filename;

		const password = request.headers.get('x-password');
		if (password) headers['X-Password'] = password;

		const delayMs = request.headers.get('x-delay-ms');
		if (delayMs) headers['X-Delay-Ms'] = delayMs;

		const backendUrl = env.BACKEND_URL || 'http://127.0.0.1:5882';
		const response = await fetch(`${backendUrl}/p`, {
			method: 'POST',
			headers,
			body: request.body,
			// @ts-expect-error Node fetch requires duplex: 'half' for streaming request bodies
			duplex: 'half'
		});

		const data = await response.json().catch(() => null);

		if (!response.ok) {
			return json(
				{
					status: 'error',
					message: data?.message || `Backend error: ${response.statusText}`
				},
				{ status: response.status }
			);
		}

		return json(data, { status: 201 });
	} catch (err: any) {
		console.error('Error creating paste in proxy:', err);
		return json(
			{ status: 'error', message: err.message || 'Internal server error' },
			{ status: 500 }
		);
	}
};

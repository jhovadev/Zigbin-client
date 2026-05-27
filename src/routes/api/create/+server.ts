import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	try {
		const { content, filename, password, expires_in, available_at } = await request.json();

		if (!content) {
			return json({ status: 'error', message: 'Missing content' }, { status: 400 });
		}

		const headers: Record<string, string> = {
			'Content-Type': 'text/plain'
		};

		if (filename) headers['X-Filename'] = filename;
		if (password) headers['X-Password'] = password;
		if (expires_in) headers['X-Expires-In'] = String(expires_in);
		if (available_at) headers['X-Available-At'] = String(available_at);

		const backendUrl = env.BACKEND_URL || 'http://127.0.0.1:5882';
		const response = await fetch(`${backendUrl}/p`, {
			method: 'POST',
			headers,
			body: content
		});

		if (!response.ok) {
			const errorText = await response.text();
			return json(
				{ status: 'error', message: `Backend error: ${errorText || response.statusText}` },
				{ status: response.status }
			);
		}

		const data = await response.json();
		return json(data, { status: 201 });
	} catch (err: any) {
		console.error('Error creating paste in proxy:', err);
		return json(
			{ status: 'error', message: err.message || 'Internal server error' },
			{ status: 500 }
		);
	}
};

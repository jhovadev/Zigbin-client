import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url, request }) => {
	const { id } = params;
	const password = url.searchParams.get('pw') || request.headers.get('X-Password');

	try {
		const headers: Record<string, string> = {};
		if (password) {
			headers['X-Password'] = password;
		}

		const backendUrl = env.BACKEND_URL || 'http://127.0.0.1:5882';
		const response = await fetch(`${backendUrl}/p/${id}`, {
			method: 'GET',
			headers
		});

		const filename = response.headers.get('X-Filename');

		// Handle specific status codes returned by the Zig backend
		if (response.status === 200) {
			const content = await response.text();
			return json({
				status: 'success',
				content,
				filename: filename || null
			});
		}

		if (response.status === 401) {
			return json({
				status: 'protected',
				message: 'This paste is password-protected'
			}, { status: 200 }); // Return 200 so the client can prompt the user for password
		}

		if (response.status === 403) {
			return json({
				status: 'error',
				error_type: 'invalid_password',
				message: 'Invalid password'
			}, { status: 200 });
		}

		if (response.status === 410) {
			return json({
				status: 'error',
				error_type: 'expired',
				message: 'Paste has expired'
			}, { status: 200 });
		}

		if (response.status === 425) {
			// Parse response to find available_at
			try {
				const body = await response.json();
				return json({
					status: 'error',
					error_type: 'early',
					message: 'Paste is not yet available',
					available_at: body.available_at
				}, { status: 200 });
			} catch {
				return json({
					status: 'error',
					error_type: 'early',
					message: 'Paste is not yet available'
				}, { status: 200 });
			}
		}

		if (response.status === 404) {
			return json({
				status: 'error',
				error_type: 'not_found',
				message: 'Paste not found'
			}, { status: 200 });
		}

		// Catch all other non-200 responses
		const errorText = await response.text();
		return json({
			status: 'error',
			message: `Backend error (${response.status}): ${errorText || response.statusText}`
		}, { status: 200 });

	} catch (err: any) {
		console.error(`Error retrieving paste ${id} in proxy:`, err);
		return json({
			status: 'error',
			message: err.message || 'Internal server error'
		}, { status: 200 });
	}
};

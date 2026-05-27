import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	try {
		const backendUrl = env.BACKEND_URL || 'http://127.0.0.1:5882';
		const response = await fetch(`${backendUrl}/`, {
			// Fast timeout of 1.5 seconds
			signal: AbortSignal.timeout(1500)
		});
		if (response.ok) {
			const data = await response.json();
			return json({ status: 'ok', message: data.message });
		}
		return json({ status: 'error', message: 'Backend unhealthy' });
	} catch (err) {
		return json({ status: 'error', message: 'Backend unreachable' });
	}
};

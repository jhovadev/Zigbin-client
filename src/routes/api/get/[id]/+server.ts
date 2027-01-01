import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';

const MAX_INLINE_PREVIEW_BYTES = 512 * 1024; // 512 KiB

export const GET: RequestHandler = async ({ params, url, request }) => {
	const { id } = params;
	const password = url.searchParams.get('pw') || request.headers.get('X-Password');
	const isDownload = url.searchParams.get('download') === '1';

	try {
		const headers: Record<string, string> = {};
		if (password) {
			headers['X-Password'] = password;
		}

		const backendUrl = env.BACKEND_URL || 'http://127.0.0.1:5882';
		const shouldConsume = isDownload || url.searchParams.get('consume') === '1';
		const consume = shouldConsume ? '1' : '0';
		const response = await fetch(`${backendUrl}/p/${encodeURIComponent(id)}?download=${consume}`, {
			method: 'GET',
			headers
		});

		const rawFilename = response.headers.get('X-Filename');
		let filename = rawFilename;
		if (rawFilename) {
			try {
				filename = decodeURIComponent(rawFilename);
			} catch {
				filename = rawFilename;
			}
		}
		const sizeStr = response.headers.get('X-File-Size');
		const sizeBytes = sizeStr ? Number(sizeStr) : 0;
		const expiresAt = response.headers.get('X-Expires-At');
		const createdAt = response.headers.get('X-Created-At');
		const kind = response.headers.get('X-Kind');
		const maxDownloads = response.headers.get('X-Max-Downloads');
		const downloadCount = response.headers.get('X-Download-Count');

		if (response.status === 200) {
			// Direct streaming download for files or explicit ?download=1
			if (isDownload) {
				const outHeaders = new Headers();
				outHeaders.set(
					'Content-Type',
					response.headers.get('Content-Type') || 'application/octet-stream'
				);
				outHeaders.set(
					'Content-Disposition',
					response.headers.get('Content-Disposition') ||
						`attachment; filename="${filename || `kawaiibin_${id}.txt`}"`
				);
				if (sizeStr) outHeaders.set('X-File-Size', sizeStr);
				outHeaders.set('X-Content-Type-Options', 'nosniff');

				return new Response(response.body, {
					status: 200,
					headers: outHeaders
				});
			}

			// For files or large payloads, cancel stream immediately and return metadata.
			// Exception: small JSON bundle manifests are inlined so the view can render them.
			const isBundleManifest =
				(filename === 'bundle.json' || (filename?.toLowerCase().endsWith('.json') ?? false)) &&
				sizeBytes <= MAX_INLINE_PREVIEW_BYTES;
			if ((filename || sizeBytes > MAX_INLINE_PREVIEW_BYTES) && !isBundleManifest) {
				await response.body?.cancel();
				return json({
					status: 'success',
					is_file: true,
					filename: filename || `kawaiibin_${id}.bin`,
					size_bytes: sizeBytes,
					expires_at: expiresAt ? Number(expiresAt) : null,
					created_at: createdAt ? Number(createdAt) : null,
					kind: kind || 'file',
					max_downloads: maxDownloads ? Number(maxDownloads) : null,
					download_count: downloadCount ? Number(downloadCount) : null
				});
			}

			const content = await response.text();
			return json({
				status: 'success',
				is_file: false,
				content,
				filename: null,
				size_bytes: sizeBytes || content.length,
				expires_at: expiresAt ? Number(expiresAt) : null,
				created_at: createdAt ? Number(createdAt) : null,
				kind: kind || 'text',
				max_downloads: maxDownloads ? Number(maxDownloads) : null,
				download_count: downloadCount ? Number(downloadCount) : null
			});
		}

		if (response.status === 401) {
			return json({ status: 'protected', message: 'Password required' }, { status: 200 });
		}

		if (response.status === 403) {
			return json(
				{ status: 'error', error_type: 'invalid_password', message: 'Invalid password' },
				{ status: 200 }
			);
		}

		if (response.status === 410) {
			const body = await response.json().catch(() => ({} as any));
			const msg = body?.message || 'Expired and deleted';
			return json(
				{ status: 'error', error_type: 'expired', message: msg },
				{ status: 200 }
			);
		}

		if (response.status === 425) {
			const body = await response.json().catch(() => ({}));
			return json(
				{
					status: 'error',
					error_type: 'early',
					message: 'Not yet available',
					available_at: body.available_at
				},
				{ status: 200 }
			);
		}

		if (response.status === 404) {
			return json(
				{ status: 'error', error_type: 'not_found', message: 'Not found' },
				{ status: 200 }
			);
		}

		const errorText = await response.text();
		return json(
			{
				status: 'error',
				message: `Backend error (${response.status}): ${errorText || response.statusText}`
			},
			{ status: 200 }
		);
	} catch (err: any) {
		console.error(`Error retrieving paste ${id} in proxy:`, err);
		return json(
			{ status: 'error', message: err.message || 'Internal server error' },
			{ status: 200 }
		);
	}
};

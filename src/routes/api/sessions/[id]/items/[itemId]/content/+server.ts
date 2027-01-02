import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, request, fetch, url }) => {
  const backendUrl = env.BACKEND_URL || "http://127.0.0.1:5882";
  const headers = new Headers();
  for (const k of ["x-owner-token", "x-viewer-token", "x-item-password", "range"]) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  const res = await fetch(`${backendUrl}/api/sessions/${params.id}/items/${params.itemId}/content${url.search}`, { headers });
  // passthrough stream
  const outHeaders = new Headers();
  for (const k of ["content-type", "content-disposition", "content-length"]) {
    const v = res.headers.get(k);
    if (v) outHeaders.set(k, v);
  }
  return new Response(res.body, { status: res.status, headers: outHeaders });
};

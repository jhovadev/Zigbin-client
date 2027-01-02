import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ params, request, fetch }) => {
  const backendUrl = env.BACKEND_URL || "http://127.0.0.1:5882";
  const headers = new Headers();
  for (const k of ["content-type", "x-owner-token", "x-filename", "x-kind", "x-item-password", "x-max-downloads"]) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  const res = await fetch(`${backendUrl}/api/sessions/${params.id}/items`, {
    method: "POST",
    headers,
    // stream body through
    body: request.body,
    // @ts-ignore duplex needed for streaming bodies in node/bun fetch
    duplex: "half",
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

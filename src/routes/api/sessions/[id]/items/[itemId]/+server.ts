import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";
const backend = () => env.BACKEND_URL || "http://127.0.0.1:5882";

export const PATCH: RequestHandler = async ({ params, request, fetch }) => {
  const headers = new Headers();
  for (const k of ["content-type", "x-owner-token"]) { const v = request.headers.get(k); if (v) headers.set(k, v); }
  const res = await fetch(`${backend()}/api/sessions/${params.id}/items/${params.itemId}`, { method: "PATCH", headers, body: await request.text() });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

export const DELETE: RequestHandler = async ({ params, request, fetch }) => {
  const headers = new Headers();
  const v = request.headers.get("x-owner-token"); if (v) headers.set("x-owner-token", v);
  const res = await fetch(`${backend()}/api/sessions/${params.id}/items/${params.itemId}`, { method: "DELETE", headers });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

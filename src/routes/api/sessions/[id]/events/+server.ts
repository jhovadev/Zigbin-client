import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params, request, fetch, url }) => {
  const backendUrl = env.BACKEND_URL || "http://127.0.0.1:5882";
  const headers = new Headers();
  for (const k of ["x-owner-token", "x-viewer-token", "accept"]) {
    const v = request.headers.get(k);
    if (v) headers.set(k, v);
  }
  const res = await fetch(`${backendUrl}/api/sessions/${params.id}/events${url.search}`, { headers });
  const out = new Headers();
  out.set("content-type", res.headers.get("content-type") ?? "text/event-stream");
  out.set("cache-control", "no-cache");
  out.set("x-accel-buffering", "no");
  return new Response(res.body, { status: res.status, headers: out });
};

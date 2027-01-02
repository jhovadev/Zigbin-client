import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

const backend = () => env.BACKEND_URL || "http://127.0.0.1:5882";

function forwardHeaders(request: Request) {
  const h = new Headers();
  for (const k of ["x-owner-token", "x-viewer-token", "content-type"]) {
    const v = request.headers.get(k);
    if (v) h.set(k, v);
  }
  return h;
}

export const GET: RequestHandler = async ({ params, request, fetch, url }) => {
  const qs = url.search ? url.search : "";
  const res = await fetch(`${backend()}/api/sessions/${params.id}${qs}`, {
    headers: forwardHeaders(request),
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

export const PATCH: RequestHandler = async ({ params, request, fetch }) => {
  const res = await fetch(`${backend()}/api/sessions/${params.id}`, {
    method: "PATCH",
    headers: forwardHeaders(request),
    body: await request.text(),
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

export const DELETE: RequestHandler = async ({ params, request, fetch }) => {
  const res = await fetch(`${backend()}/api/sessions/${params.id}`, {
    method: "DELETE",
    headers: forwardHeaders(request),
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

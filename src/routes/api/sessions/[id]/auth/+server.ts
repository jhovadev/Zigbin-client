import { env } from "$env/dynamic/private";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async ({ params, request, fetch }) => {
  const backendUrl = env.BACKEND_URL || "http://127.0.0.1:5882";
  const res = await fetch(`${backendUrl}/api/sessions/${params.id}/auth`, {
    method: "POST",
    headers: { "content-type": request.headers.get("content-type") ?? "application/json" },
    body: await request.text(),
  });
  return new Response(await res.text(), { status: res.status, headers: { "content-type": res.headers.get("content-type") ?? "application/json" } });
};

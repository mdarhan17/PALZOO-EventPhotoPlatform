import type { ApiResponse } from "@palzoo/shared";
export class ApiError extends Error { constructor(public status: number, public code: string, message: string, public details?: { path: string; message: string }[]) { super(message); } }
let refreshing: Promise<boolean> | null = null;
/** One refresh at a time, however many requests fail together. */
const refresh = () => (refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "include", headers: { "x-palzoo-client": "web" } }).then((r) => r.ok, () => false).finally(() => { setTimeout(() => (refreshing = null), 0); }));

async function call<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  const form = body instanceof FormData;
  let r: Response;
  try { r = await fetch("/api" + path, { method, credentials: "include", headers: { "x-palzoo-client": "web", ...(body && !form ? { "content-type": "application/json" } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined }); }
  catch { throw new ApiError(0, "OFFLINE", "Can't reach PALZOO. Check your connection and try again."); }
  if (r.status === 401 && retry && !/^\/auth\/(login|refresh|verify|reset)/.test(path) && (await refresh())) return call(method, path, body, false);
  const j = (await r.json().catch(() => null)) as ApiResponse<T> | null;
  if (!j) throw new ApiError(r.status, "BAD_RESPONSE", "The server didn't answer properly. Try again.");
  if (!j.ok) throw new ApiError(r.status, j.error.code, j.error.message, j.error.details as never);
  return j.data;
}
export const api = {
  get: <T = any>(p: string) => call<T>("GET", p), post: <T = any>(p: string, b?: unknown) => call<T>("POST", p, b),
  patch: <T = any>(p: string, b?: unknown) => call<T>("PATCH", p, b), del: <T = any>(p: string, b?: unknown) => call<T>("DELETE", p, b),
  refresh,
};
/** Plain file links carry only cookies and can't renew an expired session, so renew it first. */
export async function downloadFile(path: string) {
  if (!(await call("GET", "/users/me").catch(() => null))) await refresh();
  const a = document.createElement("a"); a.href = `/api${path}`; a.download = ""; document.body.append(a); a.click(); a.remove();
}
export async function downloadOriginal(mediaId: string, via = `/media/${mediaId}/download`) {
  const { url, filename } = await api.post<{ url: string; filename: string }>(via);
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
}

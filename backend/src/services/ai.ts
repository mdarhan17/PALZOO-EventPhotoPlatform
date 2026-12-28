import { config } from "../config";
import { ApiError } from "../lib/http";
/**
 * Adapter for the Python service. It never invents a result: if the service, or one model inside it,
 * is missing, callers get AI_UNAVAILABLE and the interface says so.
 */
export interface Face { box: number[]; confidence: number; embedding: number[] }
export interface AiStatus { face: boolean; search: boolean; caption: boolean; faceModel?: string }
export const aiDown = (what: string) => new ApiError(503, "AI_UNAVAILABLE", `${what} isn't available on this server right now.`);

async function call<T>(path: string, init: RequestInit, what: string, timeout = 60_000): Promise<T> {
  if (!config.AI_SERVICE_URL) throw aiDown(what);
  let r: Response;
  try { r = await fetch(config.AI_SERVICE_URL + path, { ...init, headers: { ...init.headers, "x-ai-token": config.AI_SERVICE_TOKEN }, signal: AbortSignal.timeout(timeout) }); } catch { throw aiDown(what); }
  if (r.status === 503) throw aiDown(what);
  if (!r.ok) throw new ApiError(502, "AI_ERROR", `${what} failed. Try again.`);
  return r.json() as Promise<T>;
}
const file = (b: Buffer) => { const f = new FormData(); f.set("file", new Blob([new Uint8Array(b)]), "image"); return { method: "POST", body: f }; };
export const ai = {
  status: () => call<AiStatus>("/status", {}, "AI", 3000).catch((): AiStatus => ({ face: false, search: false, caption: false })),
  faces: (img: Buffer) => call<{ model: string; faces: Face[] }>("/faces", file(img), "Face search"),
  embedImage: (img: Buffer) => call<{ embedding: number[] }>("/embed/image", file(img), "Search by description"),
  embedText: (text: string) => call<{ embedding: number[] }>("/embed/text", { method: "POST", body: JSON.stringify({ text }), headers: { "content-type": "application/json" } }, "Search by description"),
  caption: (img: Buffer) => call<{ caption: string }>("/caption", file(img), "Captions"),
};

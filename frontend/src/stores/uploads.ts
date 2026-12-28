import { create } from "zustand";
import { MEDIA_TYPES } from "@palzoo/shared";
import { api, ApiError } from "@/lib/api";
/**
 * Multipart uploads that survive a dropped connection or a closed tab. The session id is remembered per file,
 * so picking the same file again continues from the parts the server already has.
 */
export interface Item { id: string; eventId: string; file: File; albumId: string | null; sent: number; state: "queued" | "sending" | "paused" | "failed" | "done"; error?: string; pending?: boolean }
interface Plan { id: string; partSize: number; totalParts: number; done: number[]; parts: { n: number; url: string }[] }
interface Store { items: Item[]; add(eventId: string, files: File[], albumId: string | null): void; pause(id: string): void; resume(id: string): void; cancel(id: string): void; clearDone(): void }

const FILES = 2, PARTS = 3, TRIES = 5;
const key = (i: Pick<Item, "eventId" | "file">) => `pz-up:${i.eventId}:${i.file.name}:${i.file.size}:${i.file.lastModified}`;
const mem = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* ok */ } } };
const live = new Map<string, AbortController>(), sessions = new Map<string, string>();
const mimeOf = (f: File) => f.type || ({ heic: "image/heic", heif: "image/heif", mov: "video/quicktime", mp4: "video/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[f.name.split(".").pop()!.toLowerCase()] || "";

export function putPart(url: string, body: Blob, signal: AbortSignal, onProgress: (n: number) => void) {
  return new Promise<void>((ok, no) => {
    const x = new XMLHttpRequest(); x.open("PUT", url); x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => (x.status < 300 ? ok() : no(new Error(String(x.status)))); x.onerror = () => no(new Error("network"));
    const stop = () => { x.abort(); no(new DOMException("", "AbortError")); };
    signal.aborted ? stop() : signal.addEventListener("abort", stop, { once: true }); x.send(body);
  });
}
export const useUploads = create<Store>((set, get) => {
  const patch = (id: string, p: Partial<Item>) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...p } : i)) }));
  const pump = () => { for (const i of get().items) { if (get().items.filter((x) => x.state === "sending").length >= FILES) return; if (i.state === "queued") void run(i); } };
  async function run(item: Item) {
    const ctl = new AbortController(), { file } = item; live.set(item.id, ctl); patch(item.id, { state: "sending", error: undefined });
    try {
      const saved = mem.get(key(item));
      let plan = saved ? await api.get<Plan>(`/uploads/${saved}`).catch((e) => { if (e instanceof ApiError && [404, 409].includes(e.status)) return null; throw e; }) : null;
      plan ??= await api.post<Plan>(`/events/${item.eventId}/uploads`, { filename: file.name, size: file.size, mime: mimeOf(file), albumId: item.albumId });
      mem.set(key(item), plan.id); sessions.set(item.id, plan.id);
      const size = (n: number) => Math.min(plan!.partSize, file.size - (n - 1) * plan!.partSize);
      let base = plan.done.reduce((s, n) => s + size(n), 0); const moving = new Map<number, number>();
      const tick = () => patch(item.id, { sent: Math.min(file.size, base + [...moving.values()].reduce((a, b) => a + b, 0)) }); tick();
      while (plan.parts.length) {
        const queue = [...plan.parts];
        await Promise.all(Array.from({ length: PARTS }, async () => {
          for (let p = queue.shift(); p; p = queue.shift()) for (let t = 1; ; t++) {
            try { const from = (p.n - 1) * plan!.partSize; await putPart(p.url, file.slice(from, from + size(p.n)), ctl.signal, (n) => { moving.set(p!.n, n); tick(); }); moving.delete(p.n); base += size(p.n); tick(); break; }
            catch (e) { moving.delete(p.n); tick(); if ((e as Error).name === "AbortError" || t >= TRIES) throw e; await new Promise((r) => setTimeout(r, 600 * 2 ** t)); }
          }
        }));
        plan = await api.get<Plan>(`/uploads/${plan.id}`); // long files get their URLs in batches
      }
      const r = await api.post<{ moderation: string }>(`/uploads/${plan.id}/complete`);
      mem.set(key(item), null); patch(item.id, { state: "done", sent: file.size, pending: r.moderation === "PENDING" });
    } catch (e) {
      if (get().items.find((i) => i.id === item.id)?.state === "sending") patch(item.id, { state: "failed", error: e instanceof ApiError ? e.message : "The connection dropped. Your progress is saved." });
    } finally { live.delete(item.id); pump(); }
  }
  if (typeof window !== "undefined") window.addEventListener("online", () => { set((s) => ({ items: s.items.map((i) => (i.state === "failed" && i.sent ? { ...i, state: "queued" } : i)) })); pump(); });
  return {
    items: [],
    add(eventId, files, albumId) {
      set((s) => ({ items: [...s.items, ...files.map((file): Item => { const t = MEDIA_TYPES[mimeOf(file)]; const error = !t ? "Not a supported type. Use JPEG, PNG, WebP, HEIC, MP4 or MOV." : file.size > t.maxBytes ? "This file is too large." : undefined; return { id: crypto.randomUUID(), eventId, file, albumId, sent: 0, state: error ? "failed" : "queued", error }; })] })); pump();
    },
    pause(id) { patch(id, { state: "paused" }); live.get(id)?.abort(); },
    resume(id) { patch(id, { state: "queued", error: undefined }); pump(); },
    cancel(id) { const i = get().items.find((x) => x.id === id); live.get(id)?.abort(); const s = sessions.get(id); if (i && s) { mem.set(key(i), null); void api.del(`/uploads/${s}`).catch(() => {}); } set((st) => ({ items: st.items.filter((x) => x.id !== id) })); },
    clearDone() { set((s) => ({ items: s.items.filter((i) => i.state !== "done") })); },
  };
});

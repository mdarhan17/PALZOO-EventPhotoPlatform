import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Router } from "express";
import { config } from "../config";
import { hmac, randomToken, safeEqual, sha256 } from "../lib/crypto";
import { forbidden, notFound } from "../lib/http";
import { PART_SIZE } from "@palzoo/shared";
import type { Part, Storage } from "./index";

const root = config.LOCAL_STORAGE_DIR;
const at = (...p: string[]) => {
  const full = path.resolve(root, ...p);
  if (!full.startsWith(path.resolve(root) + path.sep)) throw forbidden();
  return full;
};
const MIME: Record<string, string> = { ".webp": "image/webp", ".mp4": "video/mp4", ".mov": "video/quicktime", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

/** Development driver. Same multipart and signed-URL contract as S3, backed by a folder. */
export class LocalStorage implements Storage {
  private sign(kind: string, a: string, b: string) {
    const ttl = config.SIGNED_URL_TTL * 1000;
    const exp = Math.ceil(Date.now() / ttl) * ttl + ttl;
    return { exp: String(exp), sig: hmac(`${kind}|${a}|${b}|${exp}`) };
  }
  async createMultipart() { const id = randomToken(12); await fsp.mkdir(at("parts", id), { recursive: true }); return id; }
  async partUrl(_k: string, id: string, n: number) { return `/api/storage/part/${id}/${n}?${new URLSearchParams(this.sign("part", id, String(n)))}`; }
  async listParts(_k: string, id: string): Promise<Part[]> {
    const names = await fsp.readdir(at("parts", id)).catch(() => []);
    const parts = await Promise.all(names.filter((x) => /^\d+$/.test(x)).map(async (x) => ({ n: +x, etag: sha256(x).slice(0, 16), size: (await fsp.stat(at("parts", id, x))).size })));
    return parts.sort((a, b) => a.n - b.n);
  }
  async completeMultipart(key: string, id: string, parts: Part[]) {
    await fsp.mkdir(path.dirname(at("objects", key)), { recursive: true });
    const out = fs.createWriteStream(at("objects", key));
    for (const p of parts) await pipeline(fs.createReadStream(at("parts", id, String(p.n))), out, { end: false });
    await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
    await fsp.rm(at("parts", id), { recursive: true, force: true });
  }
  async abortMultipart(_k: string, id: string) { await fsp.rm(at("parts", id), { recursive: true, force: true }); }
  async signedGet(key: string, o: { downloadAs?: string } = {}) {
    const d = o.downloadAs ?? "";
    const q = new URLSearchParams({ ...this.sign("get", key, d), ...(d ? { d } : {}) });
    return `/api/storage/o/${key}?${q}`;
  }
  async put(key: string, body: Buffer | { file: string }) {
    await fsp.mkdir(path.dirname(at("objects", key)), { recursive: true });
    if (Buffer.isBuffer(body)) await fsp.writeFile(at("objects", key), body); else await fsp.copyFile(body.file, at("objects", key));
  }
  async read(key: string) { await fsp.access(at("objects", key)); return fs.createReadStream(at("objects", key)); }
  async fetchTo(key: string, file: string) { await fsp.copyFile(at("objects", key), file); }
  async remove(ks: string[]) { await Promise.all(ks.map((k) => fsp.rm(at("objects", k), { force: true }))); }
}

const check = (kind: string, a: string, b: string, q: Record<string, unknown>) => {
  if (Number(q.exp) < Date.now() || !safeEqual(String(q.sig ?? ""), hmac(`${kind}|${a}|${b}|${q.exp}`))) throw forbidden("This link has expired. Reload the page to get a new one.");
};
export const localStorageRouter = Router();
localStorageRouter.put("/part/:id/:n", async (req, res) => {
  const { id, n } = req.params;
  check("part", id, n, req.query);
  if (!fs.existsSync(at("parts", id))) throw notFound("That upload");
  const tmp = at("parts", id, `${n}.tmp`); let size = 0;
  req.on("data", (c: Buffer) => { size += c.length; if (size > PART_SIZE) req.destroy(); });
  await pipeline(req, fs.createWriteStream(tmp));
  await fsp.rename(tmp, at("parts", id, n));
  res.status(200).end();
});
localStorageRouter.get("/o/*key", (req, res) => {
  const key = (req.params as unknown as { key: string[] }).key.join("/"), d = String(req.query.d ?? "");
  check("get", key, d, req.query);
  const file = at("objects", key);
  if (!fs.existsSync(file)) throw notFound("That file");
  res.set({ "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream", "Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-site" });
  if (d) res.attachment(d);
  res.sendFile(file, { dotfiles: "allow" });
});

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import exifr from "exifr";
import { fileTypeFromFile } from "file-type";
import sharp from "sharp";
import { MEDIA_TYPES } from "@palzoo/shared";
import { config } from "../config";
import { cosine, openVector, sealVector } from "../lib/crypto";
import { log } from "../lib/logger";
import { emitTo } from "../lib/realtime";
import { Event, FaceEmbedding, FaceMatch, MediaAsset, MediaMetadata, type MediaDoc } from "../models";
import { keys, storage } from "../storage";
import { ai } from "./ai";
import { findHighlights } from "./highlights";
import { rmQuiet, toDTO } from "./media";
import { notify } from "./notify";

const run = promisify(execFile);
const sha = (f: string) => new Promise<string>((ok, no) => { const h = createHash("sha256"); fs.createReadStream(f).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });

/* ---------- Image measurements: real pixel maths, no model needed ---------- */
export async function measure(img: Buffer) {
  // sharp's stats() reads the untouched input and ignores resize, greyscale and convolve, so this works on raw pixels.
  const { data: g, info: { width: w, height: h } } = await sharp(img).resize(512, 512, { fit: "inside" }).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sq = 0; for (const v of g) { sum += v; sq += v * v; }
  const brightness = sum / g.length, contrast = Math.sqrt(Math.max(0, sq / g.length - brightness ** 2));
  // Sharpness of the crispest tenth of the frame: a portrait with a soft background is not a blurred photo.
  const cells: number[] = [], n = 8, cw = Math.floor((w - 2) / n), ch = Math.floor((h - 2) / n);
  for (let cy = 0; cy < n; cy++) for (let cx = 0; cx < n; cx++) {
    let s = 0, s2 = 0;
    for (let y = 1 + cy * ch; y < 1 + (cy + 1) * ch; y++) for (let x = 1 + cx * cw; x < 1 + (cx + 1) * cw; x++) { const i = y * w + x, l = g[i - 1]! + g[i + 1]! + g[i - w]! + g[i + w]! - 4 * g[i]!; s += l; s2 += l * l; }
    const k = cw * ch || 1; cells.push(Math.sqrt(Math.max(0, s2 / k - (s / k) ** 2)));
  }
  const top = cells.sort((a, b) => b - a).slice(0, 7), sharpness = top.reduce((a, b) => a + b, 0) / top.length;
  const px = await sharp(img).greyscale().resize(9, 8, { fit: "fill" }).raw().toBuffer();
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x]! < px[y * 9 + x + 1]! ? "1" : "0";
  const dhash = BigInt("0b" + bits).toString(16).padStart(16, "0");
  const exposure = 1 - Math.min(1, Math.abs(brightness - 120) / 120);
  const score = Math.round(100 * (0.55 * Math.min(1, sharpness / 35) + 0.25 * exposure + 0.2 * Math.min(1, contrast / 60)));
  return { sharpness, brightness, contrast, dhash, score, blurry: sharpness < 6.5 };
}
export const hamming = (a: string, b: string) => { let x = BigInt("0x" + a) ^ BigInt("0x" + b), n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

const hex = (c: { r: number; g: number; b: number }) => "#" + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

async function decode(file: string, dir: string, mime: string): Promise<Buffer> {
  try { return await sharp(file, { limitInputPixels: 300e6 }).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer(); }
  catch (e) {
    if (!/hei[cf]/.test(mime)) throw e;
    const out = path.join(dir, "heic.jpg"); // stock libvips has no HEVC decoder; ffmpeg usually does
    await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-frames:v", "1", "-q:v", "2", out]);
    return sharp(out).resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).toBuffer();
  }
}

export async function processMedia(mediaId: string) {
  const m = (await MediaAsset.findById(mediaId)) as MediaDoc | null;
  if (!m || m.status === "READY") return;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "pz-")), src = path.join(dir, "src");
  try {
    await storage.fetchTo(m.originalKey, src);
    const real = await fileTypeFromFile(src);
    if (!real || MEDIA_TYPES[real.mime]?.kind !== m.kind) throw new Error("The file's contents don't match a supported photo or video type.");
    m.sha256 = await sha(src);
    const org = String(m.organizationId), ev = String(m.eventId), set: Record<string, unknown> = {};
    let still: Buffer; const frames: { at?: number; img: Buffer }[] = [];

    if (m.kind === "IMAGE") {
      still = await decode(src, dir, real.mime);
      const meta = await sharp(src).metadata().catch(() => null), swap = (meta?.orientation ?? 1) >= 5;
      const own = await sharp(still).metadata();
      m.width = (swap ? meta?.height : meta?.width) ?? own.width; m.height = (swap ? meta?.width : meta?.height) ?? own.height;
      // Location tags are deliberately not read into the database.
      const exif = await exifr.parse(src, ["Make", "Model", "LensModel", "ISO", "FNumber", "ExposureTime", "FocalLength", "DateTimeOriginal", "OffsetTimeOriginal"]).catch(() => null);
      if (exif) { set.exif = exif; if (exif.DateTimeOriginal instanceof Date && !isNaN(+exif.DateTimeOriginal)) m.capturedAt = exif.DateTimeOriginal; }
      m.previewKey = keys.preview(org, ev, m.id);
      await storage.put(m.previewKey, await sharp(still).resize(1800, 1800, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(), "image/webp");
      frames.push({ img: still });
    } else {
      const probe = JSON.parse((await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height", "-of", "json", src])).stdout);
      m.duration = Math.round(Number(probe.format?.duration ?? 0) * 10) / 10;
      const poster = path.join(dir, "poster.jpg"), out = path.join(dir, "preview.mp4");
      await run("ffmpeg", ["-y", "-v", "error", "-ss", String(Math.min(1, m.duration / 3)), "-i", src, "-frames:v", "1", "-q:v", "2", poster]);
      still = await fsp.readFile(poster);
      const d = await sharp(still).metadata(); m.width = d.width; m.height = d.height;
      await run("ffmpeg", ["-y", "-v", "error", "-i", src, "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out], { maxBuffer: 1e7 });
      m.previewKey = keys.video(org, ev, m.id);
      await storage.put(m.previewKey, { file: out }, "video/mp4");
      set.highlights = await findHighlights(out, m.duration).catch((e) => { log.warn(`highlights skipped for ${m.id}: ${e.message}`); return []; });
      const every = Math.max(config.VIDEO_SAMPLE_SECONDS, m.duration / config.VIDEO_MAX_SAMPLES);
      if ((await Event.findById(m.eventId))?.settings?.faceSearch) {
        await run("ffmpeg", ["-y", "-v", "error", "-i", src, "-vf", `fps=1/${every},scale='min(1280,iw)':-2`, "-q:v", "3", path.join(dir, "f%04d.jpg")]);
        for (const [i, f] of (await fsp.readdir(dir)).filter((x) => /^f\d+\.jpg$/.test(x)).sort().entries()) frames.push({ at: Math.round(i * every), img: await fsp.readFile(path.join(dir, f)) });
      }
    }
    m.thumbKey = keys.thumb(org, ev, m.id);
    await storage.put(m.thumbKey, await sharp(still).resize(560, 1120, { fit: "inside", withoutEnlargement: true }).webp({ quality: 74 }).toBuffer(), "image/webp");
    m.color = hex((await sharp(still).stats()).dominant);

    const q = await measure(still); Object.assign(set, { sharpness: q.sharpness, brightness: q.brightness, contrast: q.contrast, dhash: q.dhash });
    m.qualityScore = q.score; m.blurry = m.kind === "IMAGE" && q.blurry; // one frame says little about a whole video
    const twin = await MediaAsset.findOne({ eventId: m.eventId, sha256: m.sha256, _id: { $lt: m._id } });
    if (twin) m.duplicateOf = twin._id;
    else if (m.kind === "IMAGE") {
      const near = (await MediaMetadata.find({ eventId: m.eventId, mediaId: { $lt: m._id }, dhash: { $exists: true } }).select("mediaId dhash").lean()).find((x) => hamming(x.dhash!, q.dhash) <= 3);
      if (near) m.duplicateOf = near.mediaId;
    }
    const clip = await ai.embedImage(await sharp(still).resize(512, 512, { fit: "inside" }).jpeg().toBuffer()).catch(() => null);
    if (clip) set.clip = clip.embedding;
    await MediaMetadata.updateOne({ mediaId: m._id }, { $set: { organizationId: m.organizationId, eventId: m.eventId, ...set } }, { upsert: true });
    m.status = "READY"; m.failure = undefined;
    await m.save();
    await indexFaces(m, frames).catch((e) => log.warn(`faces skipped for ${m.id}: ${e.message}`));
    await announce(m);
  } catch (e: any) {
    log.error({ err: e, mediaId });
    // The original stays in storage whatever happens to its derivatives.
    await MediaAsset.updateOne({ _id: m._id }, { status: "FAILED", failure: String(e.message).slice(0, 300) });
    throw e;
  } finally { await rmQuiet(dir); }
}
export async function announce(m: MediaDoc) {
  if (m.status !== "READY") return;
  emitTo(`team:${m.eventId}`, "media:ready", { id: m.id });
  if (m.moderation === "APPROVED") emitTo(`event:${m.eventId}`, "media:live", (await toDTO([m], "", false))[0]);
}

/** Only runs while the organiser has face search on for the event. */
export async function indexFaces(m: MediaDoc, frames: { at?: number; img: Buffer }[]) {
  const ev = await Event.findById(m.eventId);
  if (!ev?.settings?.faceSearch) return;
  let max = 0; const rows: any[] = [], vectors: { v: number[]; at?: number }[] = [];
  for (const f of frames) {
    const r = await ai.faces(f.img);
    max = Math.max(max, r.faces.length);
    for (const face of r.faces) {
      vectors.push({ v: face.embedding, at: f.at });
      rows.push({ organizationId: m.organizationId, eventId: m.eventId, kind: "MEDIA", mediaId: m._id, template: sealVector(face.embedding), model: r.model, box: face.box, atSeconds: f.at, expiresAt: ev.expiresAt ?? undefined });
    }
  }
  await FaceEmbedding.deleteMany({ mediaId: m._id, kind: "MEDIA" });
  await FaceEmbedding.insertMany(rows);
  m.faceCount = max; await MediaAsset.updateOne({ _id: m._id }, { faceCount: max });

  // People who already searched get told about new photos of them, for as long as their consent lasts.
  for (const s of await FaceEmbedding.find({ eventId: m.eventId, kind: "SELFIE", expiresAt: { $gt: new Date() } }).select("+template")) {
    const mine = openVector(Buffer.from(s.template)); let best = { score: 0, at: undefined as number | undefined };
    for (const x of vectors) { const score = cosine(mine, x.v); if (score > best.score) best = { score, at: x.at }; }
    if (best.score < config.FACE_THRESHOLD) continue;
    await FaceMatch.updateOne({ subject: s.subject!, eventId: m.eventId, mediaId: m._id }, { $setOnInsert: { organizationId: m.organizationId, status: "CANDIDATE" }, $set: { score: best.score, atSeconds: best.at, expiresAt: s.expiresAt } }, { upsert: true });
    if (s.subject!.startsWith("u:") && m.moderation === "APPROVED") await notify(s.subject!.slice(2), { type: "FACE_MATCH", title: "A new photo may be of you", body: ev.title, link: `/g/${ev.id}/find` });
  }
}
/** Backfill when an organiser turns face search on after photos are already in. */
export async function reindexEventFaces(eventId: string) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "pz-"));
  try {
    for await (const m of MediaAsset.find({ eventId, status: "READY", kind: "IMAGE" }).cursor()) {
      if (await FaceEmbedding.exists({ mediaId: m._id })) continue;
      const f = path.join(dir, String(m._id)); await storage.fetchTo(m.previewKey!, f);
      await indexFaces(m as MediaDoc, [{ img: await sharp(f).jpeg().toBuffer() }]).catch((e) => log.warn(e.message));
      await rmQuiet(f);
    }
  } finally { await rmQuiet(dir); }
}

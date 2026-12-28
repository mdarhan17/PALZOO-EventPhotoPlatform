import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { Types } from "mongoose";
import sharp from "sharp";
import type { Highlight } from "@palzoo/shared";
import { log } from "../lib/logger";
import { emitTo } from "../lib/realtime";
import { Event, MediaAsset, MediaMetadata, Organization, Reel, type MediaDoc } from "../models";
import { keys, storage } from "../storage";
import { findHighlights } from "./highlights";
import { rmQuiet } from "./media";
import { notify } from "./notify";
import { processMedia } from "./pipeline";
const run = promisify(execFile);
const W = 1280, H = 720, FPS = 30, PHOTO = 2.5;
/** What may go in: approved, sharp enough, not a duplicate, and never another reel. */
export const reelPool = (eventId: unknown, albumId?: unknown) => ({ eventId: new Types.ObjectId(String(eventId)), status: "READY" as const, moderation: "APPROVED" as const, origin: { $ne: "REEL" as const }, blurry: { $ne: true }, duplicateOf: null, ...(albumId ? { albumId: new Types.ObjectId(String(albumId)) } : {}) });

/** The best item from each stretch of time, so one busy hour can't take over the film. */
export function spread<T extends { at: number; score: number }>(items: T[], n: number): T[] {
  const s = [...items].sort((a, b) => a.at - b.at); if (s.length <= n) return s;
  return Array.from({ length: n }, (_, i) => s.slice(Math.floor((i * s.length) / n), Math.floor(((i + 1) * s.length) / n)).reduce((a, b) => (b.score > a.score ? b : a)));
}
const enc = ["-r", String(FPS), "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", "-video_track_timescale", "30000"];
const fades = (d: number) => `fade=t=in:d=0.25,fade=t=out:st=${(d - 0.25).toFixed(2)}:d=0.25`;

async function photoClip(m: MediaDoc, dir: string, out: string) {
  const src = path.join(dir, `${m.id}.webp`), jpg = path.join(dir, `${m.id}.jpg`); await storage.fetchTo(m.previewKey!, src);
  // The whole picture stays visible; a blurred copy of itself fills the sides.
  const back = await sharp(src).resize(W * 2, H * 2, { fit: "cover" }).blur(40).modulate({ brightness: 0.55 }).toBuffer(), front = await sharp(src).resize(W * 2, H * 2, { fit: "inside" }).toBuffer();
  await sharp(back).composite([{ input: front, gravity: "centre" }]).jpeg({ quality: 92 }).toFile(jpg);
  await run("ffmpeg", ["-y", "-v", "error", "-loop", "1", "-i", jpg, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", String(PHOTO), "-vf", `zoompan=z='1+0.0007*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${PHOTO * FPS}:s=${W}x${H}:fps=${FPS},${fades(PHOTO)}`, ...enc, out]);
}
async function videoClip(file: string, start: number, len: number, sound: boolean, out: string) {
  const fit = `[0:v]split[a][b];[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2,eq=brightness=-0.18[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,fps=${FPS},setsar=1,${fades(len)}[v]`;
  await run("ffmpeg", ["-y", "-v", "error", "-ss", String(start), "-t", String(len), "-i", file, ...(sound ? [] : ["-f", "lavfi", "-t", String(len), "-i", "anullsrc=r=48000:cl=stereo"]), "-filter_complex", `${fit};[${sound ? "0:a" : "1:a"}]aresample=48000,apad,atrim=0:${len},afade=t=in:d=0.25,afade=t=out:st=${len - 0.25}:d=0.25[s]`, "-map", "[v]", "-map", "[s]", "-t", String(len), ...enc, out]);
}
export async function makeReel(id: string) {
  const r = await Reel.findOneAndUpdate({ _id: id, status: "QUEUED" }, { status: "RENDERING" }, { returnDocument: "after" });
  if (!r) return;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "reel-")); let key = "";
  try {
    const ev = await Event.findById(r.eventId); if (!ev) throw new Error("The event is gone.");
    const pool = (await MediaAsset.find(reelPool(r.eventId, r.albumId)).sort({ capturedAt: 1 }).limit(5000)) as MediaDoc[];
    const photos = pool.filter((m) => m.kind === "IMAGE"), videos = pool.filter((m) => m.kind === "VIDEO" && (m.duration ?? 0) >= 2);
    const meta = new Map((await MediaMetadata.find({ mediaId: { $in: videos.map((v) => v._id) } }).lean()).map((x) => [String(x.mediaId), x.highlights as Highlight[] | undefined]));

    type Moment = { m: MediaDoc; start: number; len: number; at: number; score: number }; const moments: Moment[] = [], file = (m: MediaDoc) => path.join(dir, `${m.id}.mp4`), have = new Set<string>();
    const get = async (m: MediaDoc) => { if (!have.has(m.id)) { await storage.fetchTo(m.previewKey!, file(m)); have.add(m.id); } return file(m); };
    for (const m of videos.slice(0, 200)) {
      let hs = meta.get(m.id); const dur = m.duration!;
      if (!hs) { hs = await findHighlights(await get(m), dur); await MediaMetadata.updateOne({ mediaId: m._id }, { highlights: hs }); await rmQuiet(file(m)); have.delete(m.id); } // uploaded before this feature existed
      const picks = hs.length ? [...hs].sort((a, b) => b.score - a.score).slice(0, 3).map((h) => ({ start: h.start, len: Math.min(4, dur - h.start), score: h.score + 1 })) : [{ start: Math.max(0, dur / 2 - 2), len: Math.min(4, dur), score: 0 }]; // nothing stood out: take the middle
      for (const p of picks) moments.push({ m, ...p, at: +m.capturedAt + p.start * 1000 });
    }
    const budget = photos.length ? r.seconds * 0.55 : r.seconds, clips = spread(moments, Math.max(1, Math.floor(budget / 4))), left = r.seconds - clips.reduce((s, c) => s + c.len, 0);
    const stills = spread(photos.map((m) => ({ m, at: +m.capturedAt, score: m.qualityScore ?? 0 })), Math.max(0, Math.floor(left / PHOTO)));
    const line = [...clips.map((c) => ({ ...c, video: true as const })), ...stills.map((s) => ({ ...s, video: false as const }))].sort((a, b) => a.at - b.at);
    if (line.length < 3) throw new Error("There weren't enough usable photos and videos.");
    const parts: string[] = [];
    for (const [i, x] of line.entries()) {
      const out = path.join(dir, `part${String(i).padStart(3, "0")}.mp4`);
      if (x.video) { const f = await get(x.m), a = (await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", f])).stdout.trim(); await videoClip(f, x.start, x.len, !!a, out); } else await photoClip(x.m, dir, out);
      parts.push(out);
    }
    const listFile = path.join(dir, "list.txt"), final = path.join(dir, "reel.mp4"); await fsp.writeFile(listFile, parts.map((p) => `file '${p}'`).join("\n"));
    await run("ffmpeg", ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", final]);

    if (!(await Reel.exists({ _id: r._id }))) return; // deleted while rendering
    const _id = new Types.ObjectId(), bytes = (await fsp.stat(final)).size, filename = `Highlights ${r.seconds}s.mp4`; key = keys.original(String(r.organizationId), String(r.eventId), String(_id), filename);
    await storage.put(key, { file: final }, "video/mp4");
    // Lands in the approval queue: a person watches it before guests do.
    await MediaAsset.create({ _id, organizationId: r.organizationId, eventId: r.eventId, albumId: r.albumId, kind: "VIDEO", origin: "REEL", filename, mime: "video/mp4", bytes, originalKey: key, capturedAt: new Date(), uploadedBy: { subject: `u:${r.createdBy}`, userId: r.createdBy, name: r.createdByName ?? "Team", isTeam: true }, moderation: "PENDING", caption: "Event highlights" });
    await Promise.all([Organization.updateOne({ _id: r.organizationId }, { $inc: { storageBytes: bytes } }), Event.updateOne({ _id: r.eventId }, { $inc: { mediaCount: 1 } })]);
    await processMedia(String(_id));
    await Reel.updateOne({ _id: r._id }, { status: "READY", mediaId: _id, clips: clips.length, photos: stills.length });
    await notify(String(r.createdBy), { type: "REEL", title: "Your highlight reel is ready", body: ev.title, link: `/app/events/${ev.id}?tab=reels` });
  } catch (e: any) {
    log.error({ err: e, reel: id });
    await Reel.updateOne({ _id: r._id }, { status: "FAILED", failure: /^(There|The event)/.test(e.message) ? e.message : "The video couldn't be put together. Try again." });
  } finally { emitTo(`team:${r.eventId}`, "reel", { id }); await rmQuiet(dir); }
}

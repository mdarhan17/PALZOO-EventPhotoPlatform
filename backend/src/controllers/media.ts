import type { Request, Response } from "express";
import { Types } from "mongoose";
import { MEDIA_TYPES, PART_SIZE, PLANS, type PlanKey } from "@palzoo/shared";
import { ApiError, bad, forbidden, notFound, send } from "../lib/http";
import { Activity, Event, EventAlbum, Favorite, MediaAsset, MediaMetadata, Organization, Subscription, UploadSession, type MediaDoc } from "../models";
import { eventAccess, mediaAccess, mediaScope } from "../services/access";
import { ai } from "../services/ai";
import { destroyMedia, pageMedia, toDTO } from "../services/media";
import { announce } from "../services/pipeline";
import { enqueue } from "../services/queue";
import { audit, notify } from "../services/notify";
import { keys, storage } from "../storage";
import { cosine } from "../lib/crypto";
import { config } from "../config";
import { log } from "../lib/logger";
import { ZipFile } from "yazl";
import fsp from "node:fs/promises"; import os from "node:os"; import path from "node:path"; import sharp from "sharp";

/* ---------- Resumable multipart uploads ---------- */
const total = (size: number) => Math.ceil(size / PART_SIZE);
async function plan(u: { key?: string | null; storageUploadId?: string | null; size?: number | null; id?: any }) {
  const have = await storage.listParts(u.key!, u.storageUploadId!), n = total(u.size!);
  const ok = new Set(have.filter((p) => p.size === (p.n === n ? u.size! - PART_SIZE * (n - 1) : PART_SIZE)).map((p) => p.n));
  const missing = Array.from({ length: n }, (_, i) => i + 1).filter((x) => !ok.has(x));
  return { id: u.id, partSize: PART_SIZE, totalParts: n, done: [...ok], parts: await Promise.all(missing.slice(0, 200).map(async (x) => ({ n: x, url: await storage.partUrl(u.key!, u.storageUploadId!, x) }))) };
}
export async function startUpload(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "upload"), { filename, size, mime, albumId } = req.valid;
  const type = MEDIA_TYPES[mime];
  if (!type) throw new ApiError(415, "UNSUPPORTED_TYPE", "Use JPEG, PNG, WebP, HEIC, MP4 or MOV.");
  if (size > type.maxBytes) throw new ApiError(413, "TOO_LARGE", `That file is over the ${Math.round(type.maxBytes / 1e6)} MB limit.`);
  const album = albumId ?? (a.albumIds.length === 1 ? a.albumIds[0] : null);
  if (album && (!(await EventAlbum.exists({ _id: album, eventId: a.event._id })) || (a.albumIds.length && !a.albumIds.includes(String(album))))) throw bad("Pick an album from this event.");
  const org = await Organization.findById(a.event.organizationId), sub = await Subscription.findOne({ organizationId: a.event.organizationId });
  if ((org?.storageBytes ?? 0) + size > PLANS[(sub?.plan ?? "STARTER") as PlanKey].storageBytes) throw new ApiError(402, "STORAGE_FULL", "This studio's storage is full. The organiser needs to free up space or change plan.");
  const mediaId = new Types.ObjectId(), key = keys.original(String(a.event.organizationId), a.event.id, String(mediaId), filename);
  const u = await UploadSession.create({ organizationId: a.event.organizationId, eventId: a.event._id, subject: a.subject, filename, mime, size, albumId: album, key, mediaId, storageUploadId: await storage.createMultipart(key, mime), expiresAt: new Date(Date.now() + 3 * 864e5) });
  send(res, await plan(u), 201);
}
async function mine(req: Request) {
  const u = await UploadSession.findById(req.params.id); if (!u) throw notFound("That upload");
  const a = await eventAccess(req.principal, String(u.eventId), "upload");
  if (u.subject !== a.subject) throw notFound("That upload");
  if (u.status !== "OPEN") throw new ApiError(409, "UPLOAD_CLOSED", "That upload is already finished.");
  return { u, a };
}
export const resumeUpload = async (req: Request, res: Response) => send(res, await plan((await mine(req)).u));
export async function completeUpload(req: Request, res: Response) {
  const { u, a } = await mine(req), parts = await storage.listParts(u.key!, u.storageUploadId!), got = parts.reduce((s, p) => s + p.size, 0);
  if (parts.length !== total(u.size!) || got !== u.size) throw new ApiError(409, "INCOMPLETE", "Some of the file hasn't arrived yet. Resume the upload.");
  const claimed = await UploadSession.findOneAndUpdate({ _id: u._id, status: "OPEN" }, { status: "COMPLETED" });
  if (!claimed) throw new ApiError(409, "UPLOAD_CLOSED", "That upload is already finished.");
  await storage.completeMultipart(u.key!, u.storageUploadId!, parts);
  const m = await MediaAsset.create({
    _id: u.mediaId, organizationId: u.organizationId, eventId: u.eventId, albumId: u.albumId, kind: MEDIA_TYPES[u.mime!]!.kind, filename: u.filename!, mime: u.mime!, bytes: u.size!, originalKey: u.key!, capturedAt: new Date(),
    uploadedBy: { subject: a.subject, name: a.name, userId: a.subject.startsWith("u:") ? a.subject.slice(2) : undefined, isTeam: a.isTeam }, moderation: a.isTeam || !a.event.settings!.requireApproval ? "APPROVED" : "PENDING",
  });
  await Promise.all([Organization.updateOne({ _id: u.organizationId }, { $inc: { storageBytes: u.size! } }), Event.updateOne({ _id: u.eventId }, { $inc: { mediaCount: 1 } }), Activity.create({ organizationId: u.organizationId, eventId: u.eventId, type: "UPLOAD", mediaId: m._id, subject: a.subject })]);
  await enqueue("media", m.id);
  send(res, { id: m.id, moderation: m.moderation }, 201);
}
export async function abortUpload(req: Request, res: Response) { const { u } = await mine(req); await storage.abortMultipart(u.key!, u.storageUploadId!); u.status = "ABORTED"; await u.save(); send(res, {}); }
export async function uploadHistory(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "upload");
  const rows = (await MediaAsset.find({ eventId: a.event._id, "uploadedBy.subject": a.subject }).sort({ createdAt: -1 }).limit(60)) as MediaDoc[];
  send(res, (await toDTO(rows, a.subject, a.isTeam)).map((d, i) => ({ ...d, failure: rows[i]!.failure })));
}

/* ---------- Library ---------- */
export async function list(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string), q = req.valid, f = mediaScope(a), and: any[] = [f];
  if (q.album) and.push({ albumId: q.album });
  if (q.type) and.push({ kind: q.type });
  if (q.from || q.to) and.push({ capturedAt: { ...(q.from ? { $gte: q.from } : {}), ...(q.to ? { $lte: q.to } : {}) } });
  if (q.uploader) and.push({ "uploadedBy.userId": new Types.ObjectId(q.uploader as string) });
  if (q.favorites) and.push({ _id: { $in: await Favorite.find({ subject: a.subject, eventId: a.event._id }).distinct("mediaId") } });
  if (q.best) and.push({ qualityScore: { $gte: 70 }, blurry: false, duplicateOf: null });
  if (q.hideFlagged) and.push({ blurry: false, duplicateOf: null });
  if (q.moderation && a.isTeam) and.push({ moderation: q.moderation }); else if (a.isTeam) and.push({ moderation: { $ne: "REJECTED" } });
  send(res, await pageMedia({ $and: and }, a, q.limit, q.cursor));
}
export async function get(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string);
  const meta = await MediaMetadata.findOne({ mediaId: media._id }).lean();
  send(res, { ...(await toDTO([media], a.subject, a.isTeam))[0], exif: a.isTeam ? (meta?.exif ?? null) : null, highlights: meta?.highlights ?? [], failure: a.isTeam ? media.failure : undefined });
}
export async function patch(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string, "team"), d = req.valid;
  if (d.moderation && !a.caps.has("manage")) throw forbidden("Only the organiser can approve or reject photos.");
  if (d.albumId && !(await EventAlbum.exists({ _id: d.albumId, eventId: a.event._id }))) throw bad("Pick an album from this event.");
  const wasLive = media.moderation === "APPROVED";
  media.set(d); if (d.caption !== undefined) media.captionSource = "person"; await media.save();
  if (!wasLive && media.moderation === "APPROVED") await announce(media);
  send(res, (await toDTO([media], a.subject, a.isTeam))[0]);
}
export async function bulkModerate(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), rows = (await MediaAsset.find({ _id: { $in: req.valid.ids }, eventId: a.event._id })) as MediaDoc[];
  for (const m of rows) { const was = m.moderation; m.moderation = req.valid.moderation; await m.save(); if (was !== "APPROVED") if (m.moderation === "APPROVED") await announce(m); }
  await audit(req, "media.moderate", { organizationId: a.event.organizationId, eventId: a.event._id, meta: { n: rows.length, to: req.valid.moderation } }); send(res, { updated: rows.length });
}
export async function remove(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string);
  if (!a.caps.has("manage") && media.uploadedBy?.subject !== a.subject) throw forbidden("Only the organiser or the person who uploaded this can delete it.");
  await destroyMedia([media]); await audit(req, "media.delete", { organizationId: a.event.organizationId, eventId: a.event._id, target: media.id, actor: a.subject, actorName: a.name }); send(res, {});
}
/** Anyone who can see a photo can flag it. It leaves the gallery until an organiser decides. */
export async function report(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string);
  media.moderation = "PENDING"; await media.save();
  await audit(req, "media.report", { organizationId: a.event.organizationId, eventId: a.event._id, target: media.id, actor: a.subject, actorName: a.name });
  await notify(a.event.createdBy, { type: "REPORT", title: "A photo was reported", body: a.event.title, link: `/app/events/${a.event.id}?tab=review` }); send(res, {});
}
export async function download(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string, "download");
  await Promise.all([Activity.create({ organizationId: a.event.organizationId, eventId: a.event._id, type: "DOWNLOAD", mediaId: media._id, subject: a.subject }), media.updateOne({ $inc: { downloads: 1 } })]);
  send(res, { url: await storage.signedGet(media.originalKey, { downloadAs: media.filename }), filename: media.filename, bytes: media.bytes });
}
/* ---------- ZIP of originals ---------- */
async function zipSet(req: Request) {
  const a = await eventAccess(req.principal, req.params.id as string, "download"), q = req.valid, and: any[] = [mediaScope(a), { moderation: "APPROVED", status: { $ne: "PROCESSING" } }];
  if (q.album) and.push({ albumId: new Types.ObjectId(q.album as string) });
  if (q.ids) and.push({ _id: { $in: q.ids.map((x: string) => new Types.ObjectId(x)) } });
  if (a.albumIds.length) and.push({ albumId: { $in: a.participant!.albumIds } });
  return { a, f: { $and: and } };
}
export async function zipInfo(req: Request, res: Response) {
  const { f } = await zipSet(req), [r] = await MediaAsset.aggregate([{ $match: f }, { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: "$bytes" } } }]);
  send(res, { files: r?.files ?? 0, bytes: r?.bytes ?? 0 });
}
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "_").slice(0, 120).trim() || "file";
/** Streams originals one at a time, uncompressed: photos don't shrink, and memory stays flat at any size. */
export async function zip(req: Request, res: Response) {
  const { a, f } = await zipSet(req), rows = (await MediaAsset.find(f).sort({ capturedAt: 1, _id: 1 })) as MediaDoc[];
  if (!rows.length) throw bad("There's nothing to download here.");
  const albums = new Map((await EventAlbum.find({ eventId: a.event._id })).map((x) => [x.id as string, safeName(x.name)])), used = new Set<string>(), z = new ZipFile();
  const fail = (e: Error) => { log.warn(`zip ${a.event.id}: ${e.message}`); res.destroy(); }; // a cut connection is honest; a quietly incomplete ZIP isn't
  z.on("error", fail);
  for (const m of rows) {
    const dir = m.albumId ? `${albums.get(String(m.albumId)) ?? "Other"}/` : "", { name, ext } = path.parse(safeName(m.filename)); let n = `${dir}${name}${ext}`;
    for (let i = 2; used.has(n.toLowerCase()); i++) n = `${dir}${name} (${i})${ext}`;
    used.add(n.toLowerCase());
    z.addReadStreamLazy(n, { compress: false, mtime: m.capturedAt, size: m.bytes }, (cb) => { if (res.destroyed) return cb(new Error("closed"), null as never); storage.read(m.originalKey).then((s) => cb(null, s), (e) => cb(e, null as never)); });
  }
  z.end();
  res.type("zip").attachment(`${safeName(a.event.title)}${req.valid.album ? ` ${albums.get(req.valid.album) ?? ""}` : ""}.zip`).set("X-Accel-Buffering", "no");
  res.on("finish", () => void Promise.all([Activity.insertMany(rows.map((m) => ({ organizationId: m.organizationId, eventId: m.eventId, type: "DOWNLOAD" as const, mediaId: m._id, subject: a.subject }))), MediaAsset.updateMany({ _id: { $in: rows.map((m) => m._id) } }, { $inc: { downloads: 1 } })]).catch((e) => log.warn(e.message)));
  z.outputStream.on("error", fail).pipe(res);
}
export async function favorite(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string);
  await Favorite.updateOne({ subject: a.subject, mediaId: media._id }, { $setOnInsert: { organizationId: a.event.organizationId, eventId: a.event._id } }, { upsert: true }); send(res, {});
}
export async function unfavorite(req: Request, res: Response) { const { a, media } = await mediaAccess(req.principal, req.params.id as string); await Favorite.deleteOne({ subject: a.subject, mediaId: media._id }); send(res, {}); }
export async function autoCaption(req: Request, res: Response) {
  const { a, media } = await mediaAccess(req.principal, req.params.id as string, "team"), f = path.join(os.tmpdir(), `cap-${media.id}`);
  if (!media.thumbKey) throw bad("This file is still being prepared.");
  await storage.fetchTo(media.thumbKey, f);
  try { media.caption = (await ai.caption(await sharp(f).jpeg().toBuffer())).caption; media.captionSource = "ai"; await media.save(); } finally { await fsp.rm(f, { force: true }); }
  send(res, (await toDTO([media], a.subject, a.isTeam))[0]);
}
/** Semantic search: the sentence and every photo are embedded in one space and compared. Not keyword matching. */
export async function search(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string), { embedding } = await ai.embedText(req.valid.q);
  const visible = new Set((await MediaAsset.find(mediaScope(a)).distinct("_id")).map(String)), scored: { id: string; s: number }[] = [];
  for await (const x of MediaMetadata.find({ eventId: a.event._id, clip: { $exists: true } }).select("mediaId +clip").lean().cursor()) if (visible.has(String(x.mediaId))) { const s = cosine(embedding, x.clip!); if (s >= config.SEARCH_MIN_SCORE) scored.push({ id: String(x.mediaId), s }); }
  scored.sort((x, y) => y.s - x.s);
  const top = scored.slice(0, 60), rows = (await MediaAsset.find({ _id: { $in: top.map((t) => t.id) } })) as MediaDoc[];
  send(res, { items: await toDTO(top.map((t) => rows.find((r) => r.id === t.id)!).filter(Boolean), a.subject, a.isTeam), nextCursor: null });
}
export const aiStatus = async (_req: Request, res: Response) => send(res, await ai.status());

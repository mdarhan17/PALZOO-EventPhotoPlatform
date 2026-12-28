import fsp from "node:fs/promises";
import type { QueryFilter } from "mongoose";
import type { MediaDTO, Page } from "@palzoo/shared";
import { ClientApproval, Event, FaceEmbedding, FaceMatch, Favorite, MediaAsset, MediaMetadata, Organization, Reel, Share, Collection, type MediaDoc } from "../models";
import { storage } from "../storage";
import type { Access } from "./access";

export async function toDTO(items: MediaDoc[], subject: string, isTeam: boolean): Promise<MediaDTO[]> {
  const favs = new Set((await Favorite.find({ subject, mediaId: { $in: items.map((m) => m._id) } }).select("mediaId").lean()).map((f) => String(f.mediaId)));
  return Promise.all(items.map(async (m) => ({
    id: m.id, eventId: String(m.eventId), kind: m.kind, status: m.status, moderation: m.moderation, filename: m.filename, bytes: m.bytes,
    width: m.width ?? 4, height: m.height ?? 3, duration: m.duration ?? undefined, color: m.color,
    thumbUrl: m.thumbKey ? await storage.signedGet(m.thumbKey) : null, previewUrl: m.previewKey ? await storage.signedGet(m.previewKey) : null,
    capturedAt: m.capturedAt.toISOString(), albumId: m.albumId ? String(m.albumId) : null, uploadedBy: m.uploadedBy?.name ?? "Guest", favorite: favs.has(m.id), faceCount: m.faceCount, caption: m.caption,
    // Technical verdicts are for the crew. Guests just see photos.
    ...(isTeam && m.qualityScore != null ? { quality: { score: m.qualityScore, sharpness: 0, blurry: m.blurry, duplicateOf: m.duplicateOf ? String(m.duplicateOf) : null } } : {}),
  })));
}
/** Keyset pagination on (capturedAt, _id): constant cost at any depth, stable while new uploads arrive. */
export async function pageMedia(filter: QueryFilter<any>, a: Pick<Access, "subject" | "isTeam">, limit: number, cursor?: string): Promise<Page<MediaDTO>> {
  const and: QueryFilter<any>[] = [filter];
  if (cursor) {
    const [t, id] = Buffer.from(cursor, "base64url").toString().split("|");
    const d = new Date(Number(t));
    if (id && /^[a-f\d]{24}$/.test(id) && !isNaN(+d)) and.push({ $or: [{ capturedAt: { $lt: d } }, { capturedAt: d, _id: { $lt: id } }] });
  }
  const rows = (await MediaAsset.find({ $and: and }).sort({ capturedAt: -1, _id: -1 }).limit(limit + 1)) as MediaDoc[];
  const more = rows.length > limit, items = rows.slice(0, limit), last = items.at(-1);
  return { items: await toDTO(items, a.subject, a.isTeam), nextCursor: more && last ? Buffer.from(`${+last.capturedAt}|${last.id}`).toString("base64url") : null };
}
export async function destroyMedia(list: MediaDoc[]) {
  if (!list.length) return;
  const ids = list.map((m) => m._id);
  await storage.remove(list.flatMap((m) => [m.originalKey, m.thumbKey, m.previewKey].filter((k): k is string => !!k)));
  await Promise.all([FaceEmbedding.deleteMany({ mediaId: { $in: ids } }), FaceMatch.deleteMany({ mediaId: { $in: ids } }), Favorite.deleteMany({ mediaId: { $in: ids } }), MediaMetadata.deleteMany({ mediaId: { $in: ids } }), Reel.deleteMany({ mediaId: { $in: ids } }), ClientApproval.deleteMany({ mediaId: { $in: ids } }), Collection.updateMany({}, { $pull: { mediaIds: { $in: ids } } }), Share.updateMany({ mediaIds: { $in: ids } }, { $pull: { mediaIds: { $in: ids } } })]);
  await MediaAsset.deleteMany({ _id: { $in: ids } });
  const bytes = list.reduce((s, m) => s + m.bytes, 0);
  await Organization.updateOne({ _id: list[0]!.organizationId }, { $inc: { storageBytes: -bytes } });
  await Event.updateOne({ _id: list[0]!.eventId }, { $inc: { mediaCount: -list.length } });
}
export const rmQuiet = (p: string) => fsp.rm(p, { recursive: true, force: true });

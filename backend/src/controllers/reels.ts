import type { Request, Response } from "express";
import type { ReelDTO } from "@palzoo/shared";
import { ApiError, bad, notFound, send } from "../lib/http";
import { me } from "../middleware/auth";
import { EventAlbum, MediaAsset, Reel, type MediaDoc } from "../models";
import { eventAccess } from "../services/access";
import { destroyMedia, toDTO } from "../services/media";
import { audit } from "../services/notify";
import { enqueue } from "../services/queue";
import { reelPool } from "../services/reel";

export async function list(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "team");
  // A render that stopped with its server would otherwise look busy forever.
  await Reel.updateMany({ eventId: a.event._id, status: { $in: ["QUEUED", "RENDERING"] }, updatedAt: { $lt: new Date(Date.now() - 45 * 60e3) } }, { status: "FAILED", failure: "This stopped partway. Try again." });
  const rows = await Reel.find({ eventId: a.event._id }).sort({ createdAt: -1 }).limit(30).lean(), media = await toDTO((await MediaAsset.find({ _id: { $in: rows.map((r) => r.mediaId).filter(Boolean) }, eventId: a.event._id })) as MediaDoc[], a.subject, true);
  send(res, rows.map((r): ReelDTO => ({ id: String(r._id), status: r.status, seconds: r.seconds, failure: r.failure ?? undefined, clips: r.clips ?? undefined, photos: r.photos ?? undefined, albumId: r.albumId ? String(r.albumId) : null, at: r.createdAt.toISOString(), by: r.createdByName ?? "Team", media: media.find((m) => m.id === String(r.mediaId)) ?? null })));
}
export async function create(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "team"), u = me(req), { seconds, albumId } = req.valid;
  if (albumId && !(await EventAlbum.exists({ _id: albumId, eventId: a.event._id }))) throw bad("Pick an album from this event.");
  if (await Reel.exists({ eventId: a.event._id, status: { $in: ["QUEUED", "RENDERING"] } })) throw new ApiError(409, "REEL_BUSY", "A reel is already being made for this event.");
  if ((await MediaAsset.countDocuments(reelPool(a.event.id, albumId))) < 3) throw new ApiError(422, "TOO_FEW", "You need at least 3 approved photos or videos that aren't blurred or duplicates.");
  const r = await Reel.create({ organizationId: a.event.organizationId, eventId: a.event._id, albumId, seconds, createdBy: u._id, createdByName: u.name });
  await audit(req, "reel.create", { organizationId: a.event.organizationId, eventId: a.event._id, target: r.id }); await enqueue("reel", r.id); send(res, { id: r.id }, 201);
}
export async function remove(req: Request, res: Response) {
  const r = await Reel.findById(req.params.id); if (!r) throw notFound("That reel");
  const a = await eventAccess(req.principal, String(r.eventId), "team"); if (!a.caps.has("manage") && String(r.createdBy) !== me(req).id) throw notFound("That reel");
  if (r.mediaId) await destroyMedia((await MediaAsset.find({ _id: r.mediaId, eventId: a.event._id })) as MediaDoc[]);
  await r.deleteOne(); send(res, {});
}

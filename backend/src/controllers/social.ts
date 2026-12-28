import type { Request, Response } from "express";
import { randomToken } from "../lib/crypto";
import { config } from "../config";
import { ApiError, bad, forbidden, notFound, send } from "../lib/http";
import { me } from "../middleware/auth";
import { Activity, ClientApproval, Collection, Event, EventParticipant, FaceMatch, Favorite, GuestbookEntry, MediaAsset, Notification, PhotoRequest, Share, type MediaDoc } from "../models";
import { eventAccess, mediaScope } from "../services/access";
import { toDTO } from "../services/media";
import { notify } from "../services/notify";
import { emitTo } from "../lib/realtime";
import { storage } from "../storage";

/** Re-checks access event by event, so a revoked guest pass empties the vault too. */
async function stillVisible(req: Request, ids: unknown[]) {
  const rows = (await MediaAsset.find({ _id: { $in: ids } }).sort({ capturedAt: -1 }).limit(500)) as MediaDoc[], out: MediaDoc[] = [];
  for (const ev of new Set(rows.map((r) => String(r.eventId)))) {
    const a = await eventAccess(req.principal, ev).catch(() => null); if (!a) continue;
    const ok = new Set((await MediaAsset.find({ $and: [mediaScope(a), { _id: { $in: rows.filter((r) => String(r.eventId) === ev).map((r) => r._id) } }] }).distinct("_id")).map(String));
    out.push(...rows.filter((r) => ok.has(r.id)));
  }
  return out.sort((x, y) => +y.capturedAt - +x.capturedAt);
}
/* ---------- Memories ---------- */
export async function memories(req: Request, res: Response) {
  const u = me(req), subject = `u:${u.id}`, scope = String(req.query.scope ?? "all");
  const [f, m, d] = await Promise.all([Favorite.find({ subject }).distinct("mediaId"), FaceMatch.find({ subject, status: { $ne: "REJECTED" } }).distinct("mediaId"), Activity.find({ subject, type: "DOWNLOAD" }).distinct("mediaId")]);
  const ids = scope === "favorites" ? f : scope === "me" ? m : scope === "downloads" ? d : [...f, ...m, ...d];
  const rows = await stillVisible(req, ids), evs = await Event.find({ _id: { $in: rows.map((r) => r.eventId) } }).select("title startsAt").lean(), dto = await toDTO(rows, subject, false);
  const now = new Date(), joined = await Event.find({ _id: { $in: await EventParticipant.find({ userId: u._id }).distinct("eventId") } }).select("title startsAt").lean();
  send(res, {
    groups: evs.sort((x, y) => +y.startsAt - +x.startsAt).map((e) => ({ eventId: String(e._id), title: e.title, startsAt: e.startsAt, items: dto.filter((x) => x.eventId === String(e._id)) })),
    // Same day and month, an earlier year.
    onThisDay: joined.filter((e) => e.startsAt.getMonth() === now.getMonth() && e.startsAt.getDate() === now.getDate() && e.startsAt.getFullYear() < now.getFullYear()).map((e) => ({ eventId: String(e._id), title: e.title, years: now.getFullYear() - e.startsAt.getFullYear() })),
  });
}
/* ---------- Collections ---------- */
export async function listCollections(req: Request, res: Response) {
  const rows = await Collection.find({ userId: me(req)._id }).sort({ updatedAt: -1 });
  send(res, await Promise.all(rows.map(async (c) => ({ id: c.id, name: c.name, count: c.mediaIds.length, covers: (await toDTO((await stillVisible(req, c.mediaIds.slice(-4))).slice(0, 3), "", false)).map((x) => x.thumbUrl) }))));
}
export const createCollection = async (req: Request, res: Response) => { const c = await Collection.create({ userId: me(req)._id, name: req.valid.name }); send(res, { id: c.id, name: c.name }, 201); };
const myCollection = async (req: Request) => { const c = await Collection.findOne({ _id: req.params.id, userId: me(req)._id }); if (!c) throw notFound("That collection"); return c; };
export const getCollection = async (req: Request, res: Response) => { const c = await myCollection(req); send(res, { id: c.id, name: c.name, items: await toDTO(await stillVisible(req, c.mediaIds), `u:${me(req).id}`, false) }); };
export async function editCollection(req: Request, res: Response) {
  const c = await myCollection(req), add = (await stillVisible(req, req.valid.add)).map((m) => m._id), rm = new Set(req.valid.remove);
  c.mediaIds = [...new Set([...c.mediaIds.map(String), ...add.map(String)])].filter((x) => !rm.has(x)).slice(0, 2000) as any; await c.save(); send(res, { count: c.mediaIds.length });
}
export const deleteCollection = async (req: Request, res: Response) => { await (await myCollection(req)).deleteOne(); send(res, {}); };
/* ---------- Share links ---------- */
export async function createShare(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "download"), { mediaIds, title, hours, allowDownload } = req.valid;
  const ids = await MediaAsset.find({ $and: [mediaScope(a), { _id: { $in: mediaIds }, status: "READY", moderation: "APPROVED" }] }).distinct("_id");
  if (!ids.length) throw bad("None of those photos can be shared.");
  const s = await Share.create({ organizationId: a.event.organizationId, eventId: a.event._id, token: randomToken(18), subject: a.subject, sharedBy: a.name, title, mediaIds: ids, allowDownload, expiresAt: new Date(Date.now() + hours * 36e5) });
  send(res, { id: s.id, url: `${config.WEB_ORIGIN}/s/${s.token}`, expiresAt: s.expiresAt }, 201);
}
async function liveShare(token: string) {
  const s = await Share.findOne({ token, expiresAt: { $gt: new Date() }, revokedAt: { $exists: false } });
  if (!s) throw new ApiError(410, "SHARE_EXPIRED", "This link has expired or was turned off.");
  return s;
}
export async function openShare(req: Request, res: Response) {
  const s = await liveShare(req.params.token as string); await s.updateOne({ $inc: { views: 1 } });
  const rows = (await MediaAsset.find({ _id: { $in: s.mediaIds }, status: "READY", moderation: "APPROVED" })) as MediaDoc[], e = await Event.findById(s.eventId).select("title");
  send(res, { title: s.title || e?.title, sharedBy: s.sharedBy, allowDownload: s.allowDownload, expiresAt: s.expiresAt, items: await toDTO(rows, "", false) });
}
export async function downloadShared(req: Request, res: Response) {
  const s = await liveShare(req.params.token as string); if (!s.allowDownload) throw forbidden("Downloads are off for this link.");
  const m = await MediaAsset.findOne({ $and: [{ _id: { $in: s.mediaIds } }, { _id: req.params.mediaId }], status: "READY", moderation: "APPROVED" }); if (!m) throw notFound("That photo");
  await Activity.create({ organizationId: s.organizationId, eventId: s.eventId, type: "DOWNLOAD", mediaId: m._id });
  send(res, { url: await storage.signedGet(m.originalKey, { downloadAs: m.filename }), filename: m.filename });
}
export async function myShares(req: Request, res: Response) { const u = me(req); send(res, (await Share.find({ subject: `u:${u.id}`, revokedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(100)).map((s) => ({ id: s.id, title: s.title, url: `${config.WEB_ORIGIN}/s/${s.token}`, count: s.mediaIds.length, views: s.views, expiresAt: s.expiresAt }))); }
export async function revokeShare(req: Request, res: Response) { const r = await Share.updateOne({ _id: req.params.id, subject: `u:${me(req).id}` }, { revokedAt: new Date() }); if (!r.matchedCount) throw notFound("That link"); send(res, {}); }
/* ---------- Guestbook and requests ---------- */
export async function guestbook(req: Request, res: Response) { const a = await eventAccess(req.principal, req.params.id as string, "guestbook"); send(res, (await GuestbookEntry.find({ eventId: a.event._id }).sort({ createdAt: -1 }).limit(100).lean()).map((g) => ({ id: String(g._id), name: g.name, message: g.message, at: g.createdAt, mine: g.subject === a.subject }))); }
export async function sign(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "guestbook"), g = await GuestbookEntry.create({ organizationId: a.event.organizationId, eventId: a.event._id, subject: a.subject, name: a.name, message: req.valid.message });
  emitTo(`event:${a.event.id}`, "guestbook", { id: g.id, name: g.name, message: g.message }); send(res, { id: g.id }, 201);
}
export async function unsign(req: Request, res: Response) {
  const g = await GuestbookEntry.findById(req.params.id); if (!g) throw notFound("That message");
  const a = await eventAccess(req.principal, String(g.eventId)); if (g.subject !== a.subject && !a.caps.has("manage")) throw forbidden(); await g.deleteOne(); send(res, {});
}
export async function requests(req: Request, res: Response) { const a = await eventAccess(req.principal, req.params.id as string), rows = await PhotoRequest.find({ eventId: a.event._id, ...(a.isTeam ? {} : { subject: a.subject }) }).sort({ createdAt: -1 }).limit(100).lean(); send(res, rows.map((r) => ({ id: String(r._id), name: r.name, message: r.message, status: r.status, at: r.createdAt }))); }
export async function requestPhoto(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string);
  await PhotoRequest.create({ organizationId: a.event.organizationId, eventId: a.event._id, subject: a.subject, userId: req.principal.user?._id, name: a.name, message: req.valid.message });
  await notify(a.event.createdBy, { type: "REQUEST", title: `${a.name} asked for a photo`, body: req.valid.message, link: `/app/events/${a.event.id}?tab=review` }); send(res, {}, 201);
}
export async function answerRequest(req: Request, res: Response) {
  const r = await PhotoRequest.findById(req.params.id); if (!r) throw notFound("That request"); const a = await eventAccess(req.principal, String(r.eventId), "team");
  r.status = req.valid.status; await r.save(); if (r.userId) await notify(String(r.userId), { type: "REQUEST", title: r.status === "DONE" ? "Your photo request is done" : "Your photo request was declined", body: a.event.title, link: `/g/${a.event.id}` }); send(res, {});
}
/* ---------- Client approval ---------- */
export async function approvals(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string); if (!a.isTeam && !a.isClient) throw forbidden();
  const rows = await ClientApproval.find({ eventId: a.event._id }).sort({ updatedAt: -1 }).limit(300).lean(), media = await toDTO((await MediaAsset.find({ _id: { $in: rows.map((r) => r.mediaId) } })) as MediaDoc[], a.subject, a.isTeam);
  send(res, rows.map((r) => ({ id: String(r._id), status: r.status, version: r.version, history: r.history, media: media.find((m) => m.id === String(r.mediaId)) })).filter((r) => r.media));
}
export async function submitApprovals(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "team"), ids = await MediaAsset.find({ _id: { $in: req.valid.mediaIds }, eventId: a.event._id, status: "READY", kind: "IMAGE" }).distinct("_id");
  for (const mediaId of ids) await ClientApproval.updateOne({ mediaId }, { $setOnInsert: { organizationId: a.event.organizationId, eventId: a.event._id, submittedBy: me(req)._id, status: "PENDING", history: [{ status: "PENDING", by: a.name, at: new Date(), note: "", mediaId }] } }, { upsert: true });
  for (const c of await EventParticipant.find({ eventId: a.event._id, isClient: true, userId: { $exists: true } })) await notify(String(c.userId), { type: "APPROVAL", title: `${ids.length} edited photos to review`, body: a.event.title, link: `/g/${a.event.id}/review` });
  send(res, { submitted: ids.length }, 201);
}
export async function decide(req: Request, res: Response) {
  const r = await ClientApproval.findById(req.params.id); if (!r) throw notFound("That review"); const a = await eventAccess(req.principal, String(r.eventId), "review");
  r.status = req.valid.status; r.history.push({ status: req.valid.status, note: req.valid.note, by: a.name, at: new Date(), mediaId: r.mediaId }); await r.save();
  if (req.valid.status !== "APPROVED") await notify(String(r.submittedBy), { type: "APPROVAL", title: req.valid.status === "REJECTED" ? "A photo was turned down" : "Changes requested on a photo", body: req.valid.note || a.event.title, link: `/app/events/${a.event.id}?tab=approvals` }); send(res, {});
}
export async function resubmit(req: Request, res: Response) {
  const r = await ClientApproval.findById(req.params.id); if (!r) throw notFound("That review"); const a = await eventAccess(req.principal, String(r.eventId), "team");
  if (!(await MediaAsset.exists({ _id: req.valid.mediaId, eventId: a.event._id, status: "READY" }))) throw bad("Pick a photo from this event.");
  r.mediaId = req.valid.mediaId; r.version += 1; r.status = "PENDING"; r.history.push({ status: "PENDING", by: a.name, at: new Date(), note: `Version ${r.version}`, mediaId: req.valid.mediaId }); await r.save(); send(res, {});
}
/* ---------- Notifications ---------- */
export async function notifications(req: Request, res: Response) { const u = me(req), [items, unread] = await Promise.all([Notification.find({ userId: u._id }).sort({ createdAt: -1 }).limit(60).lean(), Notification.countDocuments({ userId: u._id, readAt: { $exists: false } })]); send(res, { unread, items: items.map((n) => ({ id: String(n._id), type: n.type, title: n.title, body: n.body, link: n.link, at: n.createdAt, read: !!n.readAt })) }); }
export const readAll = async (req: Request, res: Response) => { await Notification.updateMany({ userId: me(req)._id, readAt: { $exists: false } }, { readAt: new Date() }); send(res, {}); };

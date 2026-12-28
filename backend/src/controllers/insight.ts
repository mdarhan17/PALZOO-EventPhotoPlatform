import type { Request, Response } from "express";
import { notFound, send } from "../lib/http";
import { superAdmin } from "../middleware/auth";
import { Activity, AuditLog, Event, EventParticipant, MediaAsset, Organization, QRAccessToken, User } from "../models";
import { eventAccess, orgAccess } from "../services/access";
import { audit } from "../services/notify";

const byDay = (match: object, days = 14) => Activity.aggregate([{ $match: { ...match, createdAt: { $gte: new Date(Date.now() - days * 864e5) } } }, { $group: { _id: { d: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d", timezone: "Asia/Kolkata" } }, t: "$type" }, n: { $sum: 1 } } }]).then((rows) =>
  Array.from({ length: days }, (_, i) => { const d = new Date(Date.now() - (days - 1 - i) * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); const n = (t: string) => rows.find((r) => r._id.d === d && r._id.t === t)?.n ?? 0; return { day: d, scans: n("SCAN"), uploads: n("UPLOAD"), downloads: n("DOWNLOAD") }; }));
const uploaders = (match: object) => MediaAsset.aggregate([{ $match: match }, { $group: { _id: "$uploadedBy.subject", name: { $last: "$uploadedBy.name" }, isTeam: { $last: "$uploadedBy.isTeam" }, n: { $sum: 1 }, bytes: { $sum: "$bytes" }, downloads: { $sum: "$downloads" } } }, { $sort: { n: -1 } }, { $limit: 8 }]).then((r) => r.map((x) => ({ name: x.name, isTeam: x.isTeam, uploads: x.n, bytes: x.bytes, downloads: x.downloads })));

export async function eventAnalytics(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), f = { eventId: a.event._id };
  const [media, bytes, guests, qr, days, top, pending, downloads, activeGuests] = await Promise.all([MediaAsset.countDocuments(f), MediaAsset.aggregate([{ $match: f }, { $group: { _id: null, b: { $sum: "$bytes" } } }]), EventParticipant.countDocuments(f), QRAccessToken.find(f).lean(), byDay(f), uploaders(f), MediaAsset.countDocuments({ ...f, moderation: "PENDING" }), Activity.countDocuments({ ...f, type: "DOWNLOAD" }), Activity.distinct("subject", { ...f, type: { $in: ["DOWNLOAD", "UPLOAD"] } })]);
  send(res, { media, bytes: bytes[0]?.b ?? 0, guests, activeGuests: activeGuests.length, scans: qr.reduce((s, q) => s + q.scans, 0), downloads, pending, days, uploaders: top });
}
export async function orgAnalytics(req: Request, res: Response) {
  const { org } = await orgAccess(req.principal, req.params.id as string), f = { organizationId: org._id };
  const [days, top, events] = await Promise.all([byDay(f), uploaders(f), Activity.aggregate([{ $match: f }, { $group: { _id: "$eventId", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }, { $lookup: { from: "events", localField: "_id", foreignField: "_id", as: "e" } }, { $unwind: "$e" }])]);
  send(res, { days, uploaders: top, popular: events.map((x) => ({ id: String(x._id), title: x.e.title, activity: x.n })) });
}
export async function admin(req: Request, res: Response) {
  superAdmin(req);
  const [users, events, media, orgs, storage, days, failed] = await Promise.all([User.countDocuments(), Event.countDocuments(), MediaAsset.countDocuments(), Organization.find().sort({ createdAt: -1 }).limit(100).populate<{ ownerId: any }>("ownerId", "name email").lean(), Organization.aggregate([{ $group: { _id: null, b: { $sum: "$storageBytes" } } }]), byDay({}), MediaAsset.countDocuments({ status: "FAILED" })]);
  const counts = await Event.aggregate([{ $group: { _id: "$organizationId", n: { $sum: 1 } } }]);
  send(res, { users, events, media, failed, bytes: storage[0]?.b ?? 0, days, orgs: orgs.map((o) => ({ id: String(o._id), name: o.name, owner: o.ownerId?.name, email: o.ownerId?.email, status: o.status, bytes: o.storageBytes, events: counts.find((c) => String(c._id) === String(o._id))?.n ?? 0 })) });
}
export async function auditLog(req: Request, res: Response) {
  let f = {};
  if (req.query.org) f = { organizationId: (await orgAccess(req.principal, String(req.query.org))).org._id }; else superAdmin(req);
  send(res, (await AuditLog.find(f).sort({ createdAt: -1 }).limit(100).lean()).map((l) => ({ id: String(l._id), action: l.action, who: l.actorName ?? "System", at: l.createdAt, meta: l.meta })));
}
export async function setOrgStatus(req: Request, res: Response) {
  superAdmin(req); const o = await Organization.findByIdAndUpdate(req.params.id, { status: req.valid.status }); if (!o) throw notFound("That organisation");
  await audit(req, `org.${req.valid.status.toLowerCase()}`, { organizationId: o._id, target: o.id }); send(res, {});
}

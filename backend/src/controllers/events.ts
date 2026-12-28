import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { PLANS, type PlanKey } from "@palzoo/shared";
import { ApiError, bad, notFound, send } from "../lib/http";
import { sendMail } from "../lib/mail";
import { config } from "../config";
import { me } from "../middleware/auth";
import { Activity, ClientApproval, Consent, Event, EventAlbum, EventParticipant, FaceEmbedding, FaceMatch, GuestbookEntry, MediaAsset, MediaMetadata, Organization, OrganizationMember, PhotoRequest, Photographer, QRAccessToken, Reel, Share, Subscription, UploadSession, User, type EventDoc, type MediaDoc } from "../models";
import { coverUrl, eventAccess, eventDTO, orgAccess } from "../services/access";
import { destroyMedia } from "../services/media";
import { audit, notify } from "../services/notify";
import { enqueue } from "../services/queue";
import { newToken } from "./qr";
import { createOrg } from "./auth";

/* ---------- Organisations ---------- */
export const createOrganization = async (req: Request, res: Response) => { const o = await createOrg(me(req), req.valid.name); send(res, { id: o.id, name: o.name }, 201); };
export async function getOrganization(req: Request, res: Response) {
  const { org, role } = await orgAccess(req.principal, req.params.id as string);
  const [sub, members, events, media, downloads] = await Promise.all([
    Subscription.findOne({ organizationId: org._id }), OrganizationMember.find({ organizationId: org._id }).populate<{ userId: any }>("userId", "name email").lean(),
    Event.countDocuments({ organizationId: org._id }), MediaAsset.countDocuments({ organizationId: org._id }), Activity.countDocuments({ organizationId: org._id, type: "DOWNLOAD" }),
  ]);
  const plan = (sub?.plan ?? "STARTER") as PlanKey;
  send(res, { id: org.id, name: org.name, role, plan: { key: plan, ...PLANS[plan] }, storageBytes: org.storageBytes, counts: { events, media, downloads }, members: members.filter((m) => m.userId).map((m) => ({ userId: String(m.userId._id), name: m.userId.name, email: m.userId.email, role: m.role })) });
}
export async function addMember(req: Request, res: Response) {
  const { org } = await orgAccess(req.principal, req.params.id as string, req.valid.role === "MANAGER" ? ["OWNER"] : undefined);
  const u = await User.findOne({ email: req.valid.email, emailVerifiedAt: { $exists: true } });
  if (!u) throw bad("No verified PALZOO account uses that email. Ask them to sign up first.");
  await OrganizationMember.create({ organizationId: org._id, userId: u._id, role: req.valid.role });
  await notify(u._id, { type: "TEAM", title: `You joined ${org.name}`, body: `Your role: ${req.valid.role.toLowerCase()}`, link: "/app" });
  await audit(req, "member.add", { organizationId: org._id, target: u.id, meta: { role: req.valid.role } });
  send(res, {}, 201);
}
export async function removeMember(req: Request, res: Response) {
  const { org } = await orgAccess(req.principal, req.params.id as string, ["OWNER"]);
  const r = await OrganizationMember.findOneAndDelete({ organizationId: org._id, userId: req.params.userId, role: { $ne: "OWNER" } });
  if (!r) throw notFound("That member");
  await Photographer.deleteMany({ organizationId: org._id, userId: r.userId });
  await audit(req, "member.remove", { organizationId: org._id, target: String(r.userId) }); send(res, {});
}
export async function deleteOrganization(req: Request, res: Response) {
  const { org } = await orgAccess(req.principal, req.params.id as string, ["OWNER"]);
  for (const e of await Event.find({ organizationId: org._id })) await wipeEvent(e as EventDoc);
  await Promise.all([OrganizationMember.deleteMany({ organizationId: org._id }), Subscription.deleteMany({ organizationId: org._id })]);
  await audit(req, "org.delete", { target: org.id }); await org.deleteOne(); send(res, {});
}

/* ---------- Events ---------- */
export async function listEvents(req: Request, res: Response) {
  const u = me(req);
  const [ms, assigned, joined] = await Promise.all([OrganizationMember.find({ userId: u._id }).lean(), Photographer.find({ userId: u._id }).lean(), EventParticipant.find({ userId: u._id }).lean()]);
  const managed = ms.filter((m) => m.role !== "PHOTOGRAPHER").map((m) => String(m.organizationId)), shot = new Set(assigned.map((p) => String(p.eventId)));
  const events = (await Event.find({ $or: [{ organizationId: { $in: managed } }, { _id: { $in: [...assigned.map((p) => p.eventId), ...joined.map((p) => p.eventId)] } }] }).sort({ startsAt: -1 }).limit(200)) as EventDoc[];
  send(res, await Promise.all(events.map(async (e) => ({
    id: e.id, title: e.title, category: e.category, startsAt: e.startsAt, location: e.location, mediaCount: e.mediaCount, expired: !!e.expiresAt && e.expiresAt < new Date(), coverUrl: await coverUrl(e),
    relation: managed.includes(String(e.organizationId)) ? "manage" : shot.has(e.id) ? "photograph" : "guest",
  }))));
}
export async function createEvent(req: Request, res: Response) {
  const { albums, password, organizationId, ...d } = req.valid;
  const { org } = await orgAccess(req.principal, organizationId);
  const plan = PLANS[((await Subscription.findOne({ organizationId: org._id }))?.plan ?? "STARTER") as PlanKey];
  if ((await Event.countDocuments({ organizationId: org._id })) >= plan.events) throw new ApiError(402, "PLAN_LIMIT", `The ${plan.label} plan covers ${plan.events} events.`);
  const e = await Event.create({ ...d, organizationId: org._id, createdBy: me(req)._id, ...(password ? { passwordHash: await bcrypt.hash(password, 10), hasPassword: true } : {}) });
  const scope = { organizationId: org._id, eventId: e._id };
  await EventAlbum.insertMany([...new Set(albums as string[])].map((name, order) => ({ ...scope, name, order })));
  await QRAccessToken.create({ ...scope, token: newToken(), label: "Main entrance", expiresAt: e.expiresAt });
  await audit(req, "event.create", { ...scope, target: e.id });
  send(res, { id: e.id }, 201);
}
export const getEvent = async (req: Request, res: Response) => send(res, await eventDTO(await eventAccess(req.principal, req.params.id as string)));
export async function patchEvent(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), { password, settings, ...d } = req.valid, e = a.event;
  if (d.coverMediaId && !(await MediaAsset.exists({ _id: d.coverMediaId, eventId: e._id, kind: "IMAGE", moderation: "APPROVED" }))) throw bad("Pick an approved photo from this event.");
  const was = e.settings!.faceSearch;
  e.set(d);
  if (settings) for (const [k, v] of Object.entries(settings)) e.set(`settings.${k}`, v);
  if (password !== undefined) e.set({ passwordHash: password ? await bcrypt.hash(password, 10) : undefined, hasPassword: !!password });
  await e.save();
  if (!was && e.settings!.faceSearch) await enqueue("reindex", e.id);
  if (was && !e.settings!.faceSearch) await wipeFaces(e); // turning it off deletes the templates, not just the button
  await audit(req, "event.update", { organizationId: e.organizationId, eventId: e._id, meta: { fields: Object.keys(req.valid) } });
  send(res, await eventDTO(await eventAccess(req.principal, e.id)));
}
const wipeFaces = async (e: EventDoc) => { await Promise.all([FaceEmbedding.deleteMany({ eventId: e._id }), FaceMatch.deleteMany({ eventId: e._id }), MediaAsset.updateMany({ eventId: e._id }, { faceCount: 0 })]); };
async function wipeEvent(e: EventDoc) {
  for (;;) { const batch = (await MediaAsset.find({ eventId: e._id }).limit(200)) as MediaDoc[]; if (!batch.length) break; await destroyMedia(batch); }
  await wipeFaces(e);
  for (const M of [EventAlbum, EventParticipant, Photographer, QRAccessToken, Share, Consent, ClientApproval, PhotoRequest, GuestbookEntry, Reel, UploadSession, MediaMetadata, Activity] as any[]) await M.deleteMany({ eventId: e._id });
  await e.deleteOne();
}
export async function deleteEvent(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage");
  await audit(req, "event.delete", { organizationId: a.event.organizationId, target: a.event.id, meta: { title: a.event.title } });
  await wipeEvent(a.event); send(res, {});
}
/* ---------- Albums ---------- */
export async function addAlbum(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "team");
  const x = await EventAlbum.create({ organizationId: a.event.organizationId, eventId: a.event._id, name: req.valid.name, order: await EventAlbum.countDocuments({ eventId: a.event._id }) });
  send(res, { id: x.id, name: x.name }, 201);
}
export async function removeAlbum(req: Request, res: Response) {
  const x = await EventAlbum.findById(req.params.id); if (!x) throw notFound("That album");
  const a = await eventAccess(req.principal, String(x.eventId), "manage");
  await MediaAsset.updateMany({ eventId: a.event._id, albumId: x._id }, { albumId: null }); // photos stay, only the grouping goes
  await QRAccessToken.updateMany({ albumId: x._id }, { revokedAt: new Date() }); await x.deleteOne(); send(res, {});
}
/* ---------- People ---------- */
export async function people(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), f = { eventId: a.event._id };
  const [crew, shooters, guests, total] = await Promise.all([
    OrganizationMember.find({ organizationId: a.event.organizationId, role: "PHOTOGRAPHER" }).populate<{ userId: any }>("userId", "name email").lean(), Photographer.find(f).lean(),
    EventParticipant.find(f).sort({ createdAt: -1 }).limit(200).lean(), EventParticipant.countDocuments(f)]);
  send(res, { photographers: crew.filter((c) => c.userId).map((c) => ({ userId: String(c.userId._id), name: c.userId.name, email: c.userId.email, assigned: shooters.some((s) => String(s.userId) === String(c.userId._id)) })), guests: guests.map((g) => ({ id: String(g._id), name: g.name, email: g.invitedEmail, isClient: g.isClient, joined: !!g.userId || !!g.qrTokenId })), guestTotal: total });
}
export async function assign(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), userId = req.valid.userId;
  if (!(await OrganizationMember.exists({ organizationId: a.event.organizationId, userId, role: "PHOTOGRAPHER" }))) throw bad("Add them to your studio as a photographer first.");
  await Photographer.create({ organizationId: a.event.organizationId, eventId: a.event._id, userId, assignedBy: me(req)._id });
  await notify(userId, { type: "ASSIGNED", title: `You're shooting ${a.event.title}`, link: `/app/events/${a.event.id}` }); send(res, {}, 201);
}
export async function unassign(req: Request, res: Response) { const a = await eventAccess(req.principal, req.params.id as string, "manage"); await Photographer.deleteOne({ eventId: a.event._id, userId: req.params.userId }); send(res, {}); }
export async function invite(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), { email, isClient } = req.valid;
  const u = await User.findOne({ email, emailVerifiedAt: { $exists: true } });
  await EventParticipant.findOneAndUpdate({ eventId: a.event._id, ...(u ? { userId: u._id } : { invitedEmail: email }) }, { $set: { isClient, invitedEmail: email }, $setOnInsert: { organizationId: a.event.organizationId, name: u?.name ?? email.split("@")[0] } }, { upsert: true });
  await sendMail(email, `You're invited to ${a.event.title}`, `Open the gallery: ${config.WEB_ORIGIN}/${u ? `g/${a.event.id}` : "register"}`);
  if (u) await notify(u._id, { type: "INVITE", title: `You're invited to ${a.event.title}`, link: `/g/${a.event.id}` });
  await audit(req, "guest.invite", { organizationId: a.event.organizationId, eventId: a.event._id, meta: { isClient } }); send(res, {}, 201);
}
export async function removeGuest(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage");
  const g = await EventParticipant.findOneAndDelete({ _id: req.params.guestId, eventId: a.event._id }); if (!g) throw notFound("That guest");
  const subject = g.userId ? `u:${g.userId}` : `p:${g.id}`;
  await Promise.all([FaceEmbedding.deleteMany({ subject, eventId: a.event._id }), FaceMatch.deleteMany({ subject, eventId: a.event._id })]); send(res, {});
}

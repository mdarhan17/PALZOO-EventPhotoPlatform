import type { Capability, EventDTO, EventRole } from "@palzoo/shared";
import { Event, EventAlbum, EventParticipant, MediaAsset, Organization, OrganizationMember, Photographer, QRAccessToken, type EventDoc, type MediaDoc, type ParticipantDoc, type UserDoc } from "../models";
import type { Principal } from "../middleware/auth";
import { ApiError, forbidden, notFound, unauthorized } from "../lib/http";
import { storage } from "../storage";

export interface Access {
  event: EventDoc; role: EventRole; caps: Set<Capability>; isTeam: boolean; isClient: boolean; name: string;
  /** Stable owner key for favourites, matches and biometrics: "u:<userId>" or "p:<participantId>". */
  subject: string; albumIds: string[]; participant?: ParticipantDoc;
}
const TEAM: Capability[] = ["view", "upload", "download", "team", "guestbook"];

/** The single gate for anything that belongs to an event. Every event-scoped handler goes through it. */
export async function eventAccess(p: Principal, eventId: string, need: Capability = "view"): Promise<Access> {
  const event = await Event.findById(eventId);
  if (!event) throw notFound("That event");
  const user = p.user, base = { event, albumIds: [] as string[] };
  let a: Access | null = null;

  if (user) {
    const subject = `u:${user.id}`, name = user.name;
    if (user.platformRole === "SUPER_ADMIN") a = { ...base, role: "ADMIN", caps: new Set([...TEAM, "manage", "review"]), isTeam: true, isClient: false, subject, name };
    else {
      const m = await OrganizationMember.findOne({ organizationId: event.organizationId, userId: user._id });
      if (m && m.role !== "PHOTOGRAPHER") a = { ...base, role: m.role, caps: new Set([...TEAM, "manage", "review"]), isTeam: true, isClient: false, subject, name };
      else if (m && (await Photographer.exists({ eventId: event._id, userId: user._id }))) a = { ...base, role: "PHOTOGRAPHER", caps: new Set(TEAM), isTeam: true, isClient: false, subject, name };
    }
    if (a && event.settings!.faceSearch) a.caps.add("face");
  }
  if (!a) {
    const pass = p.passes[event.id];
    const part = (user && (await EventParticipant.findOne({ eventId: event._id, userId: user._id }))) || (pass ? await EventParticipant.findOne({ _id: pass, eventId: event._id }) : null);
    if (!part) throw user ? forbidden("You're not on this event's guest list. Scan its QR code to join.") : unauthorized("Scan the event's QR code to get in.");
    // Revoking or expiring a QR code cuts off everyone who came in through it.
    if (part.qrTokenId) {
      const qr = await QRAccessToken.findById(part.qrTokenId);
      if (!qr || qr.revokedAt || (qr.expiresAt && qr.expiresAt < new Date())) throw new ApiError(403, "QR_REVOKED", "The QR code you used is no longer active. Ask the organiser for the new one.");
    }
    if (event.expiresAt && event.expiresAt < new Date()) throw new ApiError(410, "EVENT_EXPIRED", "This event's gallery has closed.");
    const s = event.settings!, caps = new Set<Capability>(["view"]);
    if (s.guestUpload) caps.add("upload"); if (s.guestDownload) caps.add("download"); if (s.faceSearch) caps.add("face"); if (s.guestbook) caps.add("guestbook");
    if (part.isClient) { caps.add("review"); caps.add("download"); }
    a = { ...base, role: "PARTICIPANT", caps, isTeam: false, isClient: !!part.isClient, subject: part.userId ? `u:${part.userId}` : `p:${part.id}`, name: part.name, albumIds: part.albumIds.map(String), participant: part };
  }
  if (a.role !== "ADMIN") {
    const org = await Organization.findById(event.organizationId).select("status");
    if (org?.status !== "ACTIVE") throw new ApiError(403, "ORG_SUSPENDED", "This organisation is suspended.");
  }
  if (!a.caps.has(need)) throw forbidden(need === "face" ? "Face search is turned off for this event." : undefined);
  return a;
}

/** Every event this person manages, shoots or attends. */
export async function myEventIds(u: UserDoc): Promise<string[]> {
  const orgs = await OrganizationMember.find({ userId: u._id, role: { $ne: "PHOTOGRAPHER" } }).distinct("organizationId");
  const [managed, shot, joined] = await Promise.all([Event.find({ organizationId: { $in: orgs } }).sort({ startsAt: -1 }).limit(200).distinct("_id"), Photographer.find({ userId: u._id }).distinct("eventId"), EventParticipant.find({ userId: u._id }).distinct("eventId")]);
  return [...new Set([...managed, ...shot, ...joined].map(String))].slice(0, 300);
}
/** Tenant filter plus what this person may see. Start every media query from this. */
export function mediaScope(a: Access): Record<string, any> {
  const f: Record<string, any> = { organizationId: a.event.organizationId, eventId: a.event._id };
  if (!a.isTeam) { f.status = "READY"; f.moderation = "APPROVED"; if (a.albumIds.length) f.albumId = { $in: a.albumIds }; }
  return f;
}
export async function mediaAccess(p: Principal, mediaId: string, need: Capability = "view"): Promise<{ a: Access; media: MediaDoc }> {
  const m = await MediaAsset.findById(mediaId);
  if (!m) throw notFound("That photo");
  const a = await eventAccess(p, String(m.eventId), need);
  const visible = await MediaAsset.exists({ ...mediaScope(a), _id: m._id });
  if (!visible && m.uploadedBy?.subject !== a.subject) throw notFound("That photo");
  return { a, media: m };
}
export async function orgAccess(p: Principal, orgId: string, roles: string[] = ["OWNER", "MANAGER"]) {
  if (!p.user) throw unauthorized();
  const org = await Organization.findById(orgId);
  if (!org) throw notFound("That organisation");
  if (p.user.platformRole === "SUPER_ADMIN") return { org, role: "OWNER" as const };
  const m = await OrganizationMember.findOne({ organizationId: org._id, userId: p.user._id });
  if (!m || !roles.includes(m.role)) throw forbidden();
  if (org.status !== "ACTIVE") throw new ApiError(403, "ORG_SUSPENDED", "This organisation is suspended.");
  return { org, role: m.role };
}
export async function eventDTO(a: Access): Promise<EventDTO> {
  const e = a.event;
  const [albums, counts, cover] = await Promise.all([
    EventAlbum.find({ eventId: e._id, ...(a.albumIds.length ? { _id: { $in: a.albumIds } } : {}) }).sort({ order: 1, _id: 1 }).lean(),
    MediaAsset.aggregate([{ $match: { ...mediaScope(a), ...(a.albumIds.length ? { albumId: { $in: a.participant!.albumIds } } : {}) } }, { $group: { _id: "$albumId", n: { $sum: 1 } } }]),
    coverUrl(e),
  ]);
  return {
    id: e.id, organizationId: String(e.organizationId), title: e.title, description: e.description, category: e.category, startsAt: e.startsAt.toISOString(), location: e.location,
    expiresAt: e.expiresAt?.toISOString() ?? null, hasPassword: e.hasPassword, coverUrl: cover, mediaCount: counts.reduce((s, c) => s + c.n, 0),
    albums: albums.map((x) => ({ id: String(x._id), name: x.name, count: counts.find((c) => String(c._id) === String(x._id))?.n ?? 0 })),
    settings: { guestUpload: e.settings!.guestUpload, guestDownload: e.settings!.guestDownload, requireApproval: e.settings!.requireApproval, faceSearch: e.settings!.faceSearch, guestbook: e.settings!.guestbook },
    role: a.role, caps: [...a.caps], isClient: a.isClient, ...(a.participant && !a.participant.userId ? { guestName: a.name } : {}),
  };
}
export async function coverUrl(e: EventDoc) {
  const base = { organizationId: e.organizationId, eventId: e._id, status: "READY" as const, moderation: "APPROVED" as const, kind: "IMAGE" as const };
  const m = (e.coverMediaId && (await MediaAsset.findOne({ ...base, _id: e.coverMediaId }))) || (await MediaAsset.findOne(base).sort({ qualityScore: -1 }));
  return m?.previewKey ? storage.signedGet(m.previewKey) : null;
}

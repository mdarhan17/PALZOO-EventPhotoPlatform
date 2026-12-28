import type { Request, Response } from "express";
import sharp from "sharp";
import { config } from "../config";
import { cosine, openVector, sealVector } from "../lib/crypto";
import { ApiError, bad, notFound, send } from "../lib/http";
import { me } from "../middleware/auth";
import { Consent, Event, FaceEmbedding, FaceMatch, MediaAsset, type MediaDoc } from "../models";
import { coverUrl, eventAccess, mediaScope, myEventIds, type Access } from "../services/access";
import { ai } from "../services/ai";
import { toDTO } from "../services/media";
import { audit } from "../services/notify";

const TEXT_VERSION = "2026-12";
const active = (a: Access) => Consent.findOne({ subject: a.subject, eventId: a.event._id, withdrawnAt: { $exists: false }, purpose: "FACE_MATCH" }).sort({ grantedAt: -1 });

export async function state(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "face"), [c, selfie, s] = await Promise.all([active(a), FaceEmbedding.findOne({ subject: a.subject, eventId: a.event._id, kind: "SELFIE" }), ai.status()]);
  send(res, { available: s.face, consented: !!c, searched: !!selfie, expiresAt: selfie?.expiresAt ?? null, indexed: await FaceEmbedding.countDocuments({ eventId: a.event._id, kind: "MEDIA" }) });
}
async function giveConsent(req: Request, a: Access, retentionDays: number) {
  const scope = { organizationId: a.event.organizationId, eventId: a.event._id };
  await Consent.updateMany({ subject: a.subject, eventId: a.event._id, withdrawnAt: { $exists: false } }, { withdrawnAt: new Date() });
  await Consent.create({ ...scope, subject: a.subject, textVersion: TEXT_VERSION, retentionDays, grantedAt: new Date() });
  await audit(req, "consent.grant", { ...scope, actor: a.subject, actorName: a.name });
}
export async function grant(req: Request, res: Response) { await giveConsent(req, await eventAccess(req.principal, req.params.id as string, "face"), req.valid.retentionDays); send(res, {}, 201); }
/** One clear face, or a reason why not. The image goes out of scope here and is never written anywhere. */
async function readSelfie(file?: { buffer: Buffer }) {
  if (!file) throw bad("Add a selfie.");
  const img = await sharp(file.buffer).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer().catch(() => { throw bad("That image couldn't be read. Try a JPEG or PNG."); });
  const r = await ai.faces(img), area = (b: number[]) => b[2]! * b[3]!, faces = r.faces.sort((x, y) => area(y.box) - area(x.box));
  if (!faces.length) throw new ApiError(422, "NO_FACE", "We couldn't find a face. Face the camera in even light and try again.");
  if (faces[1] && area(faces[1].box) > area(faces[0]!.box) * 0.35) throw new ApiError(422, "MANY_FACES", "There's more than one face here. Use a photo of just you.");
  return { vector: faces[0]!.embedding, model: r.model };
}
/** Stores the encrypted template for this event and matches it against this event only. */
async function matchIn(req: Request, a: Access, retentionDays: number, s: { vector: number[]; model: string }) {
  const expiresAt = new Date(Date.now() + retentionDays * 864e5), scope = { organizationId: a.event.organizationId, eventId: a.event._id };
  await FaceEmbedding.deleteMany({ subject: a.subject, eventId: a.event._id, kind: "SELFIE" });
  await FaceEmbedding.create({ ...scope, kind: "SELFIE", subject: a.subject, template: sealVector(s.vector), model: s.model, expiresAt });
  const best = new Map<string, { score: number; at?: number }>();
  for await (const f of FaceEmbedding.find({ ...scope, kind: "MEDIA", model: s.model }).select("+template mediaId atSeconds").cursor()) {
    const score = cosine(s.vector, openVector(Buffer.from(f.template))), id = String(f.mediaId);
    if (score >= config.FACE_THRESHOLD && score > (best.get(id)?.score ?? 0)) best.set(id, { score, at: f.atSeconds ?? undefined });
  }
  await FaceMatch.deleteMany({ subject: a.subject, eventId: a.event._id, status: "CANDIDATE" });
  if (best.size) await FaceMatch.bulkWrite([...best].map(([mediaId, b]) => ({ updateOne: { filter: { subject: a.subject, eventId: a.event._id, mediaId: mediaId as any }, update: { $setOnInsert: { organizationId: a.event.organizationId, status: "CANDIDATE" as const }, $set: { score: b.score, atSeconds: b.at, expiresAt } }, upsert: true } })));
  // Count only what this person may open: not photos awaiting approval, not other albums, not ones they said aren't them.
  const mine = await FaceMatch.find({ subject: a.subject, eventId: a.event._id, status: { $ne: "REJECTED" } }).distinct("mediaId"), candidates = await MediaAsset.countDocuments({ $and: [mediaScope(a), { _id: { $in: mine } }] });
  await audit(req, "face.search", { ...scope, actor: a.subject, actorName: a.name, meta: { candidates } });
  return candidates;
}
export async function search(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "face"), c = await active(a);
  if (!c) throw new ApiError(403, "CONSENT_REQUIRED", "Agree to face matching before you search.");
  send(res, { candidates: await matchIn(req, a, c.retentionDays!, await readSelfie(req.file)) });
}
/** Events this person can already open that have face search on. Nothing is matched until they pick and agree. */
export async function searchable(req: Request, res: Response) {
  const u = me(req), subject = `u:${u.id}`, open = (await Promise.all((await myEventIds(u)).map((id) => eventAccess(req.principal, id, "face").catch(() => null)))).filter((a): a is Access => !!a);
  const [searched, s] = await Promise.all([FaceEmbedding.find({ subject, kind: "SELFIE" }).distinct("eventId"), ai.status()]), done = new Set(searched.map(String));
  send(res, { available: s.face, events: await Promise.all(open.sort((x, y) => +y.event.startsAt - +x.event.startsAt).map(async (a) => ({ id: a.event.id, title: a.event.title, category: a.event.category, startsAt: a.event.startsAt, coverUrl: await coverUrl(a.event), searched: done.has(a.event.id) }))) });
}
export async function searchMany(req: Request, res: Response) {
  me(req); const { eventIds, retentionDays } = req.valid as { eventIds: string[]; retentionDays: number };
  // Every event is checked before anything is processed. One refusal stops the lot.
  const list = await Promise.all([...new Set(eventIds)].map((id) => eventAccess(req.principal, id, "face"))), s = await readSelfie(req.file), out: { id: string; title: string; candidates: number }[] = [];
  for (const a of list) { await giveConsent(req, a, retentionDays); out.push({ id: a.event.id, title: a.event.title, candidates: await matchIn(req, a, retentionDays, s) }); }
  send(res, { events: out, total: out.reduce((n, x) => n + x.candidates, 0) });
}
/** Only ever the caller's own matches. There is no endpoint that returns someone else's. */
export async function matches(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "face");
  const ms = await FaceMatch.find({ subject: a.subject, eventId: a.event._id, status: { $ne: "REJECTED" } }).sort({ score: -1 }).limit(500).lean();
  const rows = (await MediaAsset.find({ $and: [mediaScope(a), { _id: { $in: ms.map((m) => m.mediaId) } }, ...(req.query.group ? [{ faceCount: { $gte: 2 } }] : [])] })) as MediaDoc[];
  const by = new Map((await toDTO(rows, a.subject, a.isTeam)).map((d) => [d.id, d]));
  send(res, ms.filter((m) => by.has(String(m.mediaId))).map((m) => ({ ...by.get(String(m.mediaId))!, match: { id: String(m._id), score: m.score, confident: (m.score ?? 0) >= config.FACE_CONFIDENT, status: m.status, atSeconds: m.atSeconds } })));
}
export async function review(req: Request, res: Response) {
  const m = await FaceMatch.findById(req.params.id); if (!m) throw notFound("That match");
  const a = await eventAccess(req.principal, String(m.eventId)); if (m.subject !== a.subject) throw notFound("That match");
  m.status = req.valid.status; await m.save(); send(res, {});
}
export async function withdraw(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string), f = { subject: a.subject, eventId: a.event._id };
  await Promise.all([FaceEmbedding.deleteMany(f), FaceMatch.deleteMany(f), Consent.updateMany({ ...f, withdrawnAt: { $exists: false } }, { withdrawnAt: new Date() })]);
  await audit(req, "consent.withdraw", { organizationId: a.event.organizationId, eventId: a.event._id, actor: a.subject, actorName: a.name }); send(res, {});
}
export async function myConsents(req: Request, res: Response) {
  const subject = `u:${me(req).id}`, rows = await Consent.find({ subject }).sort({ grantedAt: -1 }).limit(100).lean(), evs = await Event.find({ _id: { $in: rows.map((r) => r.eventId) } }).select("title").lean();
  send(res, rows.map((r) => ({ id: String(r._id), eventId: String(r.eventId), event: evs.find((e) => String(e._id) === String(r.eventId))?.title ?? "Deleted event", grantedAt: r.grantedAt, withdrawnAt: r.withdrawnAt ?? null, retentionDays: r.retentionDays })));
}
/** Works even for events the person can no longer open. */
export async function withdrawAll(req: Request, res: Response) {
  const subject = `u:${me(req).id}`;
  await Promise.all([FaceEmbedding.deleteMany({ subject }), FaceMatch.deleteMany({ subject }), Consent.updateMany({ subject, withdrawnAt: { $exists: false } }, { withdrawnAt: new Date() })]);
  await audit(req, "consent.withdraw_all"); send(res, {});
}

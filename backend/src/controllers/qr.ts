import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { customAlphabet } from "../lib/nanoid";
import { config } from "../config";
import { ApiError, bad, notFound, send } from "../lib/http";
import { setGuestPass } from "../middleware/auth";
import { Activity, Event, EventAlbum, EventParticipant, Organization, QRAccessToken } from "../models";
import { coverUrl, eventAccess } from "../services/access";
import { audit } from "../services/notify";

export const newToken = customAlphabet(14);
const link = (t: string) => `${config.WEB_ORIGIN}/e/${t}`;
const dto = (q: any, albums: Map<string, string>) => ({ id: String(q._id), label: q.label, token: q.token, url: link(q.token), albumId: q.albumId ? String(q.albumId) : null, albumName: q.albumId ? (albums.get(String(q.albumId)) ?? null) : null, expiresAt: q.expiresAt, revoked: !!q.revokedAt, scans: q.scans, entries: q.entries });

export async function list(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage"), f = { eventId: a.event._id };
  const albums = new Map((await EventAlbum.find(f)).map((x) => [x.id as string, x.name]));
  send(res, (await QRAccessToken.find(f).sort({ revokedAt: 1, createdAt: 1 }).lean()).map((q) => dto(q, albums)));
}
export async function create(req: Request, res: Response) {
  const a = await eventAccess(req.principal, req.params.id as string, "manage");
  const album = req.valid.albumId ? await EventAlbum.findOne({ _id: req.valid.albumId, eventId: a.event._id }) : null;
  if (req.valid.albumId && !album) throw bad("Pick an album from this event.");
  const q = await QRAccessToken.create({ ...req.valid, organizationId: a.event.organizationId, eventId: a.event._id, token: newToken() });
  send(res, dto(q, new Map(album ? [[album.id, album.name]] : [])), 201);
}
async function owned(req: Request) {
  const q = await QRAccessToken.findById(req.params.id); if (!q) throw notFound("That QR code");
  return { q, a: await eventAccess(req.principal, String(q.eventId), "manage") };
}
export async function revoke(req: Request, res: Response) {
  const { q, a } = await owned(req); q.revokedAt = new Date(); await q.save();
  await audit(req, "qr.revoke", { organizationId: a.event.organizationId, eventId: a.event._id, target: q.id }); send(res, {});
}
/** New code, same purpose. The old one and every guest session opened with it stop working. */
export async function regenerate(req: Request, res: Response) {
  const { q, a } = await owned(req); q.revokedAt = new Date(); await q.save();
  const n = await QRAccessToken.create({ organizationId: q.organizationId, eventId: q.eventId, label: q.label, albumId: q.albumId, expiresAt: q.expiresAt, token: newToken() });
  await audit(req, "qr.regenerate", { organizationId: a.event.organizationId, eventId: a.event._id, target: n.id }); send(res, dto(n, new Map()), 201);
}
const ink = { dark: "#080812ff", light: "#ffffffff" };
export async function png(req: Request, res: Response) {
  const { q } = await owned(req);
  res.type("png").attachment(`palzoo-qr-${q.token}.png`).send(await QRCode.toBuffer(link(q.token), { width: 1200, margin: 3, errorCorrectionLevel: "Q", color: ink }));
}
/** A4 poster, vector shapes, print-ready. The code itself stays black on white so any phone can read it. */
export async function poster(req: Request, res: Response) {
  const { q, a } = await owned(req), W = 595.28, H = 841.89;
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `${a.event.title} QR poster` } });
  res.type("pdf").attachment(`palzoo-poster-${q.token}.pdf`); doc.pipe(res);
  doc.rect(0, 0, W, H).fill("#080812");
  const cx = W / 2, cy = 470, cols = ["#7028E8", "#FF2D95", "#9747FF", "#245BFF"];
  for (let ring = 0; ring < 2; ring++) for (let i = 0; i < 12; i++) {
    doc.save().rotate(i * 30 + ring * 15, { origin: [cx, cy] }).fillOpacity(ring ? 0.85 : 0.6).fillColor(cols[(i + ring) % 4]!);
    const r0 = 120, r1 = ring ? 235 : 285, w = ring ? 42 : 58;
    doc.moveTo(cx, cy - r0).bezierCurveTo(cx - w, cy - (r0 + r1) / 2, cx - w * 0.5, cy - r1 + 12, cx, cy - r1).bezierCurveTo(cx + w * 0.5, cy - r1 + 12, cx + w, cy - (r0 + r1) / 2, cx, cy - r0).fill().restore();
  }
  doc.fillOpacity(1).roundedRect(cx - 135, cy - 135, 270, 270, 28).fill("#ffffff");
  doc.image(await QRCode.toBuffer(link(q.token), { width: 1000, margin: 1, errorCorrectionLevel: "Q", color: ink }), cx - 115, cy - 115, { width: 230 });
  const title = a.event.title.replace(/[^\x20-\xff]/g, "").trim() || "Our event";
  let size = 46; doc.font("Helvetica-Bold"); while (size > 20 && doc.fontSize(size).heightOfString(title, { width: W - 96 }) > 110) size -= 2;
  doc.fillColor("#ffffff").fontSize(size).text(title, 48, 52, { width: W - 96, align: "center" });
  doc.font("Helvetica").fontSize(17).fillColor("#FFE341").text("Scan to see, share and find your photos", 48, H - 92, { width: W - 96, align: "center" });
  doc.fontSize(11).fillColor("#b9b6cf").text("No app needed. PALZOO", 48, H - 62, { width: W - 96, align: "center" });
  doc.end();
}

/* ---------- Public: what a scan opens ---------- */
async function live(token: string) {
  const q = await QRAccessToken.findOne({ token }); if (!q) throw notFound("This QR code");
  const e = await Event.findById(q.eventId).select("+passwordHash"); if (!e) throw notFound("That event");
  if (q.revokedAt || (q.expiresAt && q.expiresAt < new Date())) throw new ApiError(410, "QR_REVOKED", "This QR code is no longer active. Ask the organiser for the new one.");
  if (e.expiresAt && e.expiresAt < new Date()) throw new ApiError(410, "EVENT_EXPIRED", "This event's gallery has closed.");
  if ((await Organization.findById(e.organizationId))?.status !== "ACTIVE") throw new ApiError(403, "ORG_SUSPENDED", "This event isn't available.");
  return { q, e };
}
export async function open(req: Request, res: Response) {
  const { q, e } = await live(req.params.token as string);
  q.scans += 1; await q.updateOne({ $inc: { scans: 1 } });
  await Activity.create({ organizationId: e.organizationId, eventId: e._id, type: "SCAN", qrTokenId: q._id });
  const inside = await eventAccess(req.principal, e.id).then((a) => !a.participant?.qrTokenId || String(a.participant.qrTokenId) === q.id, () => false);
  const album = q.albumId ? await EventAlbum.findById(q.albumId) : null;
  // Before the password is given, only the name and date are shown. No cover photo.
  send(res, { eventId: e.id, title: e.title, category: e.category, startsAt: e.startsAt, location: e.hasPassword && !inside ? "" : e.location, coverUrl: e.hasPassword && !inside ? null : await coverUrl(e as any), needsPassword: e.hasPassword && !inside, albumName: album?.name ?? null, inside, suggestedName: req.principal.user?.name ?? "" });
}
export async function enter(req: Request, res: Response) {
  const { q, e } = await live(req.params.token as string), user = req.principal.user, { name, password } = req.valid;
  if (e.hasPassword && !(await bcrypt.compare(password ?? "", e.passwordHash ?? ""))) throw new ApiError(403, "WRONG_PASSWORD", "That event password isn't right.");
  const albumIds = q.albumId ? [q.albumId] : [], scope = { organizationId: e.organizationId, eventId: e._id };
  if (user) {
    const p = await EventParticipant.findOne({ eventId: e._id, userId: user._id });
    if (!p) await EventParticipant.create({ ...scope, userId: user._id, name: user.name, qrTokenId: q._id, albumIds });
    else if (p.qrTokenId) { p.qrTokenId = q._id; if (!albumIds.length) p.albumIds = []; else if (p.albumIds.length) p.albumIds = [...new Set([...p.albumIds.map(String), String(q.albumId)])] as any; await p.save(); }
  } else {
    const p = await EventParticipant.create({ ...scope, name, qrTokenId: q._id, albumIds });
    setGuestPass(res, e.id, p.id);
  }
  await q.updateOne({ $inc: { entries: 1 } }); send(res, { eventId: e.id }, 201);
}

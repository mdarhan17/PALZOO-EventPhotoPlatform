/** npm run seed: wipes the database it points at, then builds a demo studio through the real pipeline. Refuses to run in production. */
import { execFileSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import bcrypt from "bcryptjs"; import mongoose from "mongoose"; import sharp from "sharp";
import { scene, SCENES, type SceneKind } from "@palzoo/shared";
import { config, isProd } from "../config";
import * as M from "../models";
import { keys, storage } from "../storage";
import { processMedia } from "../services/pipeline";
import { newToken } from "../controllers/qr";
if (isProd) throw new Error("The seed deletes everything. It won't run with NODE_ENV=production.");
const PASSWORD = "palzoo-demo";
await mongoose.connect(config.MONGODB_URI); await mongoose.connection.dropDatabase(); await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
const passwordHash = await bcrypt.hash(PASSWORD, 10), user = (name: string, email: string, extra = {}) => M.User.create({ name, email, passwordHash, emailVerifiedAt: new Date(), ...extra });
const [admin, owner, manager, shooter, client, guest] = await Promise.all([user("Asha Admin", "admin@palzoo.demo", { platformRole: "SUPER_ADMIN" }), user("Farhan Kasim", "owner@palzoo.demo"), user("Leela Rao", "manager@palzoo.demo"), user("Joel Dsouza", "photographer@palzoo.demo"), user("Tara Shetty", "client@palzoo.demo"), user("Dev Nair", "guest@palzoo.demo")]);
const org = await M.Organization.create({ name: "Marigold Studio", ownerId: owner._id }), O = { organizationId: org._id };
await M.OrganizationMember.create([{ ...O, userId: owner._id, role: "OWNER" }, { ...O, userId: manager._id, role: "MANAGER" }, { ...O, userId: shooter._id, role: "PHOTOGRAPHER" }]); await M.Subscription.create({ ...O, plan: "STUDIO", status: "DEMO" });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "seed-")); let n = 0;
async function add(ev: any, albumId: any, kind: SceneKind, seed: number, by: any, o: { pending?: boolean; blur?: boolean; video?: boolean; name?: string } = {}) {
  const s = SCENES.find((x) => x.kind === kind)!, _id = new mongoose.Types.ObjectId(), filename = o.name ?? `${o.video ? "MOV" : "IMG"}_${2041 + n++}.${o.video ? "mp4" : "jpg"}`, file = path.join(tmp, filename);
  let img = sharp(Buffer.from(scene(kind, seed)), { density: 200 }).resize({ width: Math.round(s.w * 2.5) }); if (o.blur) img = img.blur(26);
  if (o.video) { const w = 1280, h = 896; await img.resize(w, h, { fit: "cover" }).jpeg().toFile(file + ".jpg"); execFileSync("ffmpeg", ["-y", "-v", "error", "-loop", "1", "-i", file + ".jpg", "-vf", `scale=2560:-2,zoompan=z='1+0.0018*on':d=150:s=${w}x${h}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'`, "-t", "6", "-r", "25", "-pix_fmt", "yuv420p", "-preset", "veryfast", file]); } else await img.jpeg({ quality: 92 }).toFile(file);
  const mime = o.video ? "video/mp4" : "image/jpeg", bytes = fs.statSync(file).size, originalKey = keys.original(String(org._id), ev.id, String(_id), filename); await storage.put(originalKey, { file }, mime);
  await M.MediaAsset.create({ ...O, _id, eventId: ev._id, albumId, kind: o.video ? "VIDEO" : "IMAGE", filename, mime, bytes, originalKey, capturedAt: new Date(+ev.startsAt + (9 + n / 3) * 36e5), uploadedBy: { subject: by.subject ?? `u:${by.id}`, userId: by._id, name: by.name, isTeam: !!by.team }, moderation: o.pending ? "PENDING" : "APPROVED" });
  await processMedia(String(_id)); await M.Organization.updateOne({ _id: org._id }, { $inc: { storageBytes: bytes } }); await M.Event.updateOne({ _id: ev._id }, { $inc: { mediaCount: 1 } });
  await M.Activity.create({ ...O, eventId: ev._id, type: "UPLOAD", mediaId: _id, subject: `u:${by.id}`, createdAt: new Date(Date.now() - ((n * 5) % 9) * 864e5) } as any); return _id;
}
const team = Object.assign(shooter, { team: true });
async function event(title: string, category: any, daysAgo: number, location: string, albums: string[], settings = {}, description = "") {
  const e = await M.Event.create({ ...O, title, category, startsAt: new Date(new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 10)), location, description, createdBy: owner._id, settings });
  const al = await M.EventAlbum.insertMany(albums.map((name, order) => ({ ...O, eventId: e._id, name, order }))), qr = await M.QRAccessToken.create({ ...O, eventId: e._id, token: newToken(), label: "Main entrance" });
  await M.Photographer.create({ ...O, eventId: e._id, userId: shooter._id, assignedBy: owner._id }); return { e: e as any, al, qr };
}
const w = await event("Tara & Kabir", "WEDDING", 4, "Bekal, Kasaragod", ["Haldi", "Sangeet", "Wedding", "Reception"], { faceSearch: true }, "Three days, two families, one very long lunch. Add whatever you caught.");
const [haldi, sangeet, wed, rec] = w.al, ids: any[] = [];
for (const [al, k, sd] of [[haldi, "haldi", 1], [haldi, "lunch", 2], [haldi, "haldi", 6], [sangeet, "stage", 1], [sangeet, "dance", 3], [sangeet, "stage", 9], [wed, "mandap", 1], [wed, "dance", 8], [wed, "mandap", 12], [rec, "sparkler", 1], [rec, "crowd", 5], [rec, "sparkler", 14], [rec, "cake", 3], [rec, "lunch", 11]] as [any, SceneKind, number][]) ids.push(await add(w.e, al._id, k, sd, team));
await w.e.updateOne({ coverMediaId: ids[3] });
await add(w.e, sangeet!._id, "dance", 21, team, { video: true, name: "baraat.mp4" }); await add(w.e, rec!._id, "sparkler", 22, team, { blur: true });
await M.EventParticipant.create([{ ...O, eventId: w.e._id, userId: client._id, name: client.name, isClient: true, invitedEmail: client.email }, { ...O, eventId: w.e._id, userId: guest._id, name: guest.name }]);
await add(w.e, rec!._id, "crowd", 31, guest, { pending: true }); await add(w.e, rec!._id, "cake", 32, guest, { pending: true }); await add(w.e, rec!._id, "stage", 33, guest);
await M.ClientApproval.create(ids.slice(6, 10).map((mediaId, i) => ({ ...O, eventId: w.e._id, mediaId, submittedBy: shooter._id, status: i === 3 ? ("APPROVED" as const) : ("PENDING" as const), history: [{ status: "PENDING", by: shooter.name, at: new Date(), note: "", mediaId }] })));
await M.GuestbookEntry.create([{ ...O, eventId: w.e._id, subject: `u:${guest.id}`, name: "Dev Nair", message: "Best sangeet I have ever been late to." }, { ...O, eventId: w.e._id, subject: "seed", name: "Nani", message: "Eat properly and call me on Sundays." }]);
await M.PhotoRequest.create({ ...O, eventId: w.e._id, subject: `u:${guest.id}`, userId: guest._id, name: guest.name, message: "Did anyone get the moment the turban fell off?" });
await M.Favorite.create([ids[0], ids[4], ids[9]].map((mediaId) => ({ ...O, eventId: w.e._id, subject: `u:${guest.id}`, mediaId }))); await M.Collection.create({ userId: guest._id, name: "For the frame", mediaIds: [ids[6], ids[9], ids[4]] });
const c = await event("Utsav 2026", "COLLEGE", 19, "Mangaluru", ["Stage", "Crowd"], { guestbook: true, faceSearch: true }); await M.EventParticipant.create({ ...O, eventId: c.e._id, userId: guest._id, name: guest.name }); for (const [i, k, s] of [[0, "stage", 41], [1, "crowd", 42], [0, "crowd", 43], [1, "stage", 44]] as [number, SceneKind, number][]) await add(c.e, c.al[i]!._id, k, s, team);
const b = await event("Nani turns seventy", "BIRTHDAY", 365, "Home, Kasaragod", ["Cake", "Family"]); for (const [k, s] of [["cake", 51], ["lunch", 52], ["haldi", 53]] as [SceneKind, number][]) await add(b.e, b.al[0]!._id, k, s, team);
await M.EventParticipant.create({ ...O, eventId: b.e._id, userId: guest._id, name: guest.name });
// Backdated demo traffic, so the charts have something to draw.
for (let d = 0; d < 9; d++) { const at = new Date(Date.now() - d * 864e5), k = [6, 14, 31, 44, 38, 12, 5, 3, 2][d]!; await M.Activity.insertMany([...Array.from({ length: k }, () => ({ ...O, eventId: w.e._id, type: "SCAN", qrTokenId: w.qr._id, createdAt: at })), ...Array.from({ length: Math.round(k / 2) }, (_, i) => ({ ...O, eventId: w.e._id, type: "DOWNLOAD", mediaId: ids[i % ids.length], createdAt: at }))] as any); await w.qr.updateOne({ $inc: { scans: k, entries: Math.round(k * 0.6) } }); }
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nDemo ready. Password for every account: ${PASSWORD}\n${[["Super admin", admin], ["Studio owner", owner], ["Event manager", manager], ["Photographer", shooter], ["Client (guest)", client], ["Guest", guest]].map(([r, u]: any) => `  ${r.padEnd(15)} ${u.email}`).join("\n")}\n\nGuest QR link: ${config.WEB_ORIGIN}/e/${w.qr.token}\n`);
await mongoose.disconnect(); process.exit(0);

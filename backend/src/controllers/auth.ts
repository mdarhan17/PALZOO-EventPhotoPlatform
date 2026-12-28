import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { UserDTO } from "@palzoo/shared";
import { config } from "../config";
import { otp, randomToken, sha256 } from "../lib/crypto";
import { ApiError, bad, send, unauthorized } from "../lib/http";
import { sendMail } from "../lib/mail";
import { cookieBase, me } from "../middleware/auth";
import { Activity, Collection, Consent, EventParticipant, FaceEmbedding, FaceMatch, Favorite, Notification, Organization, OrganizationMember, OtpCode, PendingSignup, Photographer, Session, Subscription, User, type UserDoc } from "../models";
import { audit } from "../services/notify";

const REFRESH_DAYS = 30;
export async function userDTO(u: UserDoc): Promise<UserDTO> {
  const ms = await OrganizationMember.find({ userId: u._id }).populate<{ organizationId: { _id: unknown; name: string } }>("organizationId", "name").lean();
  return { id: u.id, name: u.name, email: u.email, phone: u.phone ?? undefined, bio: u.bio ?? undefined, platformRole: u.platformRole, emailVerified: !!u.emailVerifiedAt, orgs: ms.filter((m) => m.organizationId).map((m) => ({ id: String(m.organizationId._id), name: m.organizationId.name, role: m.role })) };
}
async function issue(res: Response, u: UserDoc, family = randomToken(12)) {
  const refresh = randomToken(32);
  await Session.create({ userId: u._id, family, tokenHash: sha256(refresh), expiresAt: new Date(Date.now() + REFRESH_DAYS * 864e5) });
  res.cookie("pz_at", jwt.sign({ typ: "access" }, config.JWT_SECRET, { subject: u.id, expiresIn: "15m" }), { ...cookieBase, path: "/", maxAge: 15 * 60e3 });
  res.cookie("pz_rt", refresh, { ...cookieBase, sameSite: "strict", path: "/api/auth", maxAge: REFRESH_DAYS * 864e5 });
}
const clear = (res: Response) => { res.clearCookie("pz_at", { path: "/" }); res.clearCookie("pz_rt", { path: "/api/auth" }); };

async function sendCode(email: string, purpose: "RESET") {
  const c = otp();
  await OtpCode.findOneAndUpdate({ email, purpose }, { codeHash: sha256(`${email}:${c}`), attempts: 0, expiresAt: new Date(Date.now() + 10 * 60e3) }, { upsert: true });
  await sendMail(email, "Reset your PALZOO password", `Your code is ${c}. It works for 10 minutes. If you didn't ask for it, ignore this email.`);
}
async function useCode(email: string, purpose: "RESET", code: string) {
  // Counted atomically before the comparison, so parallel guesses can't slip past the limit.
  const row = await OtpCode.findOneAndUpdate({ email, purpose, expiresAt: { $gt: new Date() } }, { $inc: { attempts: 1 } }, { returnDocument: "after" });
  if (!row || row.attempts > 5) throw bad("That code has expired. Ask for a new one.");
  if (row.codeHash !== sha256(`${email}:${code}`)) throw bad("That code isn't right.");
  await row.deleteOne();
}
/** Invitations are addressed to an email, so they attach only once that email is proven. */
async function claimInvites(u: UserDoc) {
  for (const p of await EventParticipant.find({ invitedEmail: u.email, userId: { $exists: false } })) {
    if (await EventParticipant.exists({ eventId: p.eventId, userId: u._id })) await p.deleteOne();
    else { p.userId = u._id; p.name = u.name; await p.save(); }
  }
}

const PENDING = "pz_su";
/** The code only works in the browser that asked for it, so nobody else's sign-up can slip their password under this email. */
async function mailSignupCode(p: { _id: unknown; email: string }) {
  const c = otp();
  await PendingSignup.updateOne({ _id: p._id }, { codeHash: sha256(`${p.email}:${c}`), attempts: 0, codeExpiresAt: new Date(Date.now() + 10 * 60e3) });
  await sendMail(p.email, "Your PALZOO code", `Your code is ${c}. It works for 10 minutes, on the device where you signed up. If you didn't ask for it, ignore this email.`);
}
const holdSignup = (res: Response, token: string) => res.cookie(PENDING, token, { ...cookieBase, sameSite: "strict", path: "/api/auth", maxAge: 864e5 });
const heldSignup = (req: Request, email: string) => (req.cookies?.[PENDING] ? PendingSignup.findOne({ tokenHash: sha256(req.cookies[PENDING]), email, expiresAt: { $gt: new Date() } }) : null);

export async function register(req: Request, res: Response) {
  const { name, email, password, organizationName } = req.valid;
  if (await User.exists({ email, emailVerifiedAt: { $exists: true } })) throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists. Sign in instead.");
  const token = randomToken(32), now = Date.now();
  const p = await PendingSignup.create({ tokenHash: sha256(token), email, name, passwordHash: await bcrypt.hash(password, 12), organizationName, codeHash: "-", codeExpiresAt: new Date(now), expiresAt: new Date(now + 864e5) });
  await mailSignupCode(p); holdSignup(res, token);
  send(res, { email }, 201);
}
export async function createOrg(u: UserDoc, name: string) {
  const o = await Organization.create({ name, ownerId: u._id });
  await OrganizationMember.create({ organizationId: o._id, userId: u._id, role: "OWNER" });
  await Subscription.create({ organizationId: o._id });
  return o;
}
export async function verify(req: Request, res: Response) {
  const { email, code } = req.valid, held = await heldSignup(req, email);
  if (!held) throw bad("Enter the code on the device where you signed up, or sign up again here.");
  const p = await PendingSignup.findOneAndUpdate({ _id: held._id, codeExpiresAt: { $gt: new Date() } }, { $inc: { attempts: 1 } }, { returnDocument: "after" });
  if (!p || p.attempts > 5) throw bad("That code has expired. Ask for a new one.");
  if (p.codeHash !== sha256(`${email}:${code}`)) throw bad("That code isn't right.");
  const old = await User.findOne({ email });
  if (old?.emailVerifiedAt) throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists. Sign in instead.");
  const u = old ?? new User({ email });
  u.set({ name: p.name, passwordHash: p.passwordHash, emailVerifiedAt: new Date() }); await u.save();
  if (p.organizationName && !(await OrganizationMember.exists({ userId: u._id, role: "OWNER" }))) await createOrg(u, p.organizationName);
  await PendingSignup.deleteMany({ email }); res.clearCookie(PENDING, { path: "/api/auth" });
  await claimInvites(u); await issue(res, u);
  send(res, await userDTO(u));
}
export async function resend(req: Request, res: Response) {
  const p = await heldSignup(req, req.valid.email);
  if (p) await mailSignupCode(p);
  send(res, { sent: true });
}
const DUMMY = bcrypt.hashSync("no-such-user", 12);
export async function login(req: Request, res: Response) {
  const u = await User.findOne({ email: req.valid.email }).select("+passwordHash");
  const ok = await bcrypt.compare(req.valid.password, u?.passwordHash ?? DUMMY);
  if (!u?.emailVerifiedAt) for (const p of await PendingSignup.find({ email: req.valid.email, expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(5)) {
    if (!(await bcrypt.compare(req.valid.password, p.passwordHash))) continue;
    const token = randomToken(32); await PendingSignup.updateOne({ _id: p._id }, { tokenHash: sha256(token) }); holdSignup(res, token); await mailSignupCode(p);
    throw new ApiError(403, "EMAIL_UNVERIFIED", "Confirm your email first. We've sent you a code.");
  }
  if (!u?.emailVerifiedAt || !ok || u.disabledAt) throw unauthorized("Email or password is wrong.");
  await issue(res, u); send(res, await userDTO(u));
}
export async function refresh(req: Request, res: Response) {
  const raw = req.cookies?.pz_rt;
  if (!raw) throw unauthorized();
  const hash = sha256(raw);
  const s = await Session.findOneAndUpdate({ tokenHash: hash, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } }, { usedAt: new Date() });
  if (!s) {
    const used = await Session.findOne({ tokenHash: hash });
    // A spent token coming back means it was copied: end the whole family. Two tabs racing within 10s is normal.
    if (used?.usedAt && Date.now() - +used.usedAt > 10_000) { await Session.deleteMany({ family: used.family }); clear(res); }
    throw unauthorized();
  }
  const u = await User.findById(s.userId);
  if (!u || u.disabledAt) { clear(res); throw unauthorized(); }
  await issue(res, u, s.family); send(res, await userDTO(u));
}
export async function logout(req: Request, res: Response) {
  if (req.cookies?.pz_rt) { const s = await Session.findOne({ tokenHash: sha256(req.cookies.pz_rt) }); if (s) await Session.deleteMany({ family: s.family }); }
  clear(res); send(res, {});
}
export async function forgot(req: Request, res: Response) {
  if (await User.exists({ email: req.valid.email, emailVerifiedAt: { $exists: true } })) await sendCode(req.valid.email, "RESET");
  send(res, { sent: true }); // same answer either way, so emails can't be probed
}
export async function reset(req: Request, res: Response) {
  await useCode(req.valid.email, "RESET", req.valid.code);
  const u = await User.findOneAndUpdate({ email: req.valid.email }, { passwordHash: await bcrypt.hash(req.valid.password, 12), emailVerifiedAt: new Date() }, { returnDocument: "after" });
  if (!u) throw unauthorized();
  await Session.deleteMany({ userId: u._id }); await claimInvites(u); await issue(res, u);
  send(res, await userDTO(u));
}
export const getMe = async (req: Request, res: Response) => send(res, req.principal.user ? await userDTO(req.principal.user) : null);
export async function patchMe(req: Request, res: Response) { const u = me(req); u.set(req.valid); await u.save(); send(res, await userDTO(u)); }
export async function deleteMe(req: Request, res: Response) {
  const u = (await User.findById(me(req)._id).select("+passwordHash"))!;
  if (!(await bcrypt.compare(req.valid.password, u.passwordHash))) throw bad("Password is wrong.");
  if (await Organization.exists({ ownerId: u._id })) throw new ApiError(409, "OWNS_ORG", "You own an organisation. Delete it from the Studio page first, then delete your account.");
  const subject = `u:${u.id}`;
  await Promise.all([FaceEmbedding.deleteMany({ subject }), FaceMatch.deleteMany({ subject }), Consent.deleteMany({ subject }), Favorite.deleteMany({ subject }), Collection.deleteMany({ userId: u._id }), Notification.deleteMany({ userId: u._id }), EventParticipant.deleteMany({ userId: u._id }), Photographer.deleteMany({ userId: u._id }), OrganizationMember.deleteMany({ userId: u._id }), Session.deleteMany({ userId: u._id }), Activity.updateMany({ subject }, { $unset: { subject: 1 } })]);
  await audit(req, "account.delete", { target: subject });
  await u.deleteOne(); clear(res); send(res, {});
}

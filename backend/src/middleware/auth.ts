import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { User, type UserDoc } from "../models";
import { ApiError, forbidden, unauthorized } from "../lib/http";

/** Who is asking: a signed-in user, one or more guest passes, or both. */
export interface Principal { user: UserDoc | null; passes: Record<string, string> } // eventId -> participantId
declare global { namespace Express { interface Request { principal: Principal; valid: any } } }

const GUEST = "pz_g_";
export async function principalFrom(cookies: Record<string, string | undefined>): Promise<Principal> {
  const p: Principal = { user: null, passes: {} };
  if (cookies.pz_at) {
    try {
      const { sub, typ } = jwt.verify(cookies.pz_at, config.JWT_SECRET, { algorithms: ["HS256"] }) as jwt.JwtPayload;
      if (typ === "access") { const u = await User.findById(sub); if (u && !u.disabledAt) p.user = u; }
    } catch { /* expired: the client refreshes */ }
  }
  for (const [k, v] of Object.entries(cookies)) if (k.startsWith(GUEST) && v) {
    try {
      const t = jwt.verify(v, config.JWT_SECRET, { algorithms: ["HS256"] }) as jwt.JwtPayload;
      if (t.typ === "guest" && k === GUEST + t.ev) p.passes[t.ev as string] = t.sub!;
    } catch { /* ignore */ }
  }
  return p;
}
export async function attachPrincipal(req: Request, _res: Response, next: NextFunction) { req.principal = await principalFrom(req.cookies ?? {}); next(); }
export const cookieBase = { httpOnly: true, sameSite: "lax", secure: config.COOKIE_SECURE } as const;
export function setGuestPass(res: Response, eventId: string, participantId: string) {
  res.cookie(GUEST + eventId, jwt.sign({ typ: "guest", ev: eventId }, config.JWT_SECRET, { subject: participantId, expiresIn: "30d" }), { ...cookieBase, maxAge: 30 * 864e5, path: "/" });
}
export const me = (req: Request): UserDoc => { if (!req.principal.user) throw unauthorized(); return req.principal.user; };
export const superAdmin = (req: Request) => { const u = me(req); if (u.platformRole !== "SUPER_ADMIN") throw forbidden(); return u; };

/** Cookie auth needs CSRF cover: a cross-site form cannot set this header, and CORS blocks scripts that try. */
export function csrf(req: Request, _res: Response, next: NextFunction) {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.get("x-palzoo-client") !== "web") throw new ApiError(403, "CSRF", "Missing X-Palzoo-Client header.");
  next();
}

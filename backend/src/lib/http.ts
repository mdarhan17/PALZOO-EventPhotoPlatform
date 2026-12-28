import type { Response } from "express";
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}
export const bad = (m: string, d?: unknown) => new ApiError(400, "BAD_REQUEST", m, d);
export const unauthorized = (m = "Sign in to continue.") => new ApiError(401, "UNAUTHENTICATED", m);
export const forbidden = (m = "You don't have access to this.") => new ApiError(403, "FORBIDDEN", m);
export const notFound = (what = "That") => new ApiError(404, "NOT_FOUND", `${what} doesn't exist or was removed.`);
export const send = (res: Response, data: unknown, status = 200) => res.status(status).json({ ok: true, data });

import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { MulterError } from "multer";
import { ApiError } from "../lib/http";
import { log } from "../lib/logger";
export const notFoundHandler = (_req: Request, res: Response) => { res.status(404).json({ ok: false, error: { code: "NOT_FOUND", message: "No such endpoint." } }); };
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  let e: ApiError;
  if (err instanceof ApiError) e = err;
  else if (err instanceof ZodError) e = new ApiError(400, "VALIDATION", err.issues[0]?.message ?? "Check the form.", err.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  else if (err instanceof MulterError) e = new ApiError(400, "UPLOAD", err.code === "LIMIT_FILE_SIZE" ? "That file is too large." : err.message);
  else if (err?.code === 11000) e = new ApiError(409, "CONFLICT", "That already exists.");
  else if (err?.name === "CastError") e = new ApiError(400, "VALIDATION", "Invalid id.");
  else if (err?.type?.startsWith?.("entity.")) e = new ApiError(400, "BAD_JSON", "The request body could not be read.");
  else { log.error({ err, url: req.url }); e = new ApiError(500, "INTERNAL", "Something broke on our side. Try again."); }
  if (res.headersSent) return void res.destroy();
  res.status(e.status).json({ ok: false, error: { code: e.code, message: e.message, details: e.details } });
}

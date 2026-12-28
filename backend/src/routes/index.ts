import { Router, type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { z } from "zod";
import { config } from "../config";
import { routes } from "./table";
const limiter = (limit: number, windowMs: number) => rateLimit({ windowMs, limit: config.NODE_ENV === "test" ? 1e6 : limit, standardHeaders: "draft-8", legacyHeaders: false, message: { ok: false, error: { code: "RATE_LIMITED", message: "Too many tries. Wait a minute and try again." } } });
const limits = { auth: limiter(30, 10 * 60e3), heavy: limiter(60, 60e3), zip: limiter(20, 10 * 60e3) };
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12e6, files: 1 } });
export const api = Router();
api.use(limiter(1200, 60e3));
for (const r of routes) {
  const chain: RequestHandler[] = [];
  if (r.limit) chain.push(limits[r.limit]);
  if (r.file) chain.push(upload.single(r.file));
  if (r.body || r.query) chain.push((req, _res, next) => { req.valid = (r.body ?? r.query)!.parse(r.body ? (req.body ?? {}) : req.query); next(); });
  api[r.m](r.p, ...chain, r.h);
}
export const openapi = {
  openapi: "3.1.0", info: { title: "PALZOO API", version: "0.2.0", description: "Cookie sessions. State-changing calls need the header X-Palzoo-Client: web. Every response is {ok:true,data} or {ok:false,error:{code,message,details}}." }, servers: [{ url: "/api" }],
  paths: routes.reduce<Record<string, any>>((acc, r) => {
    const p = r.p.replace(/:(\w+)/g, "{$1}"), js = (s: any) => z.toJSONSchema(s, { io: "input", unrepresentable: "any" });
    (acc[p] ??= {})[r.m] = {
      summary: r.s, tags: [r.p.split("/")[1]],
      parameters: [...[...r.p.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })), ...(r.query ? Object.entries((js(r.query) as any).properties ?? {}).map(([name, schema]) => ({ name, in: "query", schema })) : [])],
      ...(r.body && !r.file ? { requestBody: { required: true, content: { "application/json": { schema: js(r.body) } } } } : r.file ? { requestBody: { content: { "multipart/form-data": { schema: { type: "object", properties: { ...(r.body ? (js(r.body) as any).properties : {}), [r.file]: { type: "string", format: "binary" } } } } } } } : {}),
      responses: { 200: { description: "OK" }, 400: { description: "Invalid input" }, 401: { description: "Not signed in" }, 403: { description: "Not allowed" }, 404: { description: "Not found" } },
    };
    return acc;
  }, {}),
};

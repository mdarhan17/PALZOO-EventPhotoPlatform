import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";
import { pinoHttp } from "pino-http";
import swagger from "swagger-ui-express";
import { config } from "./config";
import { log } from "./lib/logger";
import { attachPrincipal, csrf } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/error";
import { api, openapi } from "./routes";
import { localStorageRouter } from "./storage/local";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1); app.disable("x-powered-by");
  app.use("/api/docs", swagger.serve, swagger.setup(openapi));
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true, allowedHeaders: ["content-type", "x-palzoo-client"] }));
  if (config.NODE_ENV !== "test") app.use(pinoHttp({ logger: log, autoLogging: { ignore: (r) => !!r.url?.startsWith("/api/storage") }, serializers: { req: (r) => ({ method: r.method, url: r.url }) } }));
  app.get("/api/health", (_q, r) => { const up = mongoose.connection.readyState === 1; r.status(up ? 200 : 503).json({ ok: up }); });
  app.get("/api/openapi.json", (_q, r) => { r.json(openapi); });
  if (config.STORAGE_DRIVER === "local") app.use("/api/storage", localStorageRouter); // signed URLs carry their own proof
  app.use(express.json({ limit: "1mb" }), cookieParser(), csrf, attachPrincipal);
  app.use("/api", api);
  app.use(notFoundHandler, errorHandler);
  return app;
}

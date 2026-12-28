import type { Server as Http } from "node:http";
import cookieParser from "cookie-parser";
import { Server } from "socket.io";
import { config } from "../config";
import { principalFrom } from "../middleware/auth";
import { eventAccess } from "../services/access";
import { setIo } from "./realtime";
export function startSockets(http: Http) {
  const io = new Server(http, { path: "/api/socket.io", cors: { origin: config.WEB_ORIGIN, credentials: true } }), parse = cookieParser();
  io.on("connection", async (s) => {
    const req: any = { headers: s.handshake.headers }; parse(req, {} as any, () => {});
    const p = await principalFrom(req.cookies ?? {});
    if (p.user) s.join(`user:${p.user.id}`);
    // Same gate as HTTP. Album-only guests don't join: the live stream covers the whole event.
    s.on("join", async (id: unknown, ack?: (ok: boolean) => void) => {
      const a = typeof id === "string" ? await eventAccess(p, id).catch(() => null) : null;
      if (a && !a.albumIds.length) { s.join(`event:${id}`); if (a.isTeam) s.join(`team:${id}`); }
      ack?.(!!a);
    });
  });
  setIo(io); return io;
}

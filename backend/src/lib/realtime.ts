import type { Server } from "socket.io";
import { Redis } from "ioredis";
import { config } from "../config";
/** Live events reach browsers from any process: with Redis they travel over pub/sub, so a separate worker can speak too. */
const CHANNEL = "palzoo:live";
let io: Server | null = null;
const pub = config.REDIS_URL ? new Redis(config.REDIS_URL) : null;
export function setIo(s: Server) {
  io = s;
  if (!config.REDIS_URL) return;
  const sub = new Redis(config.REDIS_URL);
  void sub.subscribe(CHANNEL);
  sub.on("message", (_c, raw) => { const { room, name, payload } = JSON.parse(raw); io?.to(room).emit(name, payload); });
}
export function emitTo(room: string, name: string, payload: unknown) {
  if (pub) void pub.publish(CHANNEL, JSON.stringify({ room, name, payload }));
  else io?.to(room).emit(name, payload);
}

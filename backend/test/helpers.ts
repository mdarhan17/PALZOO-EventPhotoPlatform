import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { createApp } from "../src/app";
import { outbox } from "../src/lib/mail";
import { idle } from "../src/services/queue";
export const app = createApp();
export const fixture = (n: string) => fs.readFileSync(path.join(import.meta.dirname, "fixtures", n));
let mem: { stop(): Promise<unknown> } | null = null;
/** TEST_MONGODB_URI points at a throwaway server; otherwise one is downloaded and run in memory. */
export async function connect() {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) { const { MongoMemoryServer } = await import("mongodb-memory-server"); const s = await MongoMemoryServer.create(); mem = s; uri = s.getUri(); }
  await mongoose.connect(uri, { dbName: `palzoo_test_${process.pid}` }); await mongoose.connection.dropDatabase(); await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}
export async function disconnect() { await idle(); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); await mem?.stop(); }
export type Agent = ReturnType<typeof client>;
export function client() {
  const a = request.agent(app), h = { "x-palzoo-client": "web" };
  const go = (m: "get" | "post" | "patch" | "delete") => async (url: string, body?: object) => { const r = a[m]("/api" + url).set(h); const x = await (body ? r.send(body) : r); return { status: x.status, data: x.body?.data as any, error: x.body?.error as any, res: x }; };
  return { agent: a, get: go("get"), post: go("post"), patch: go("patch"), del: go("delete") };
}
export const lastCode = (to: string) => /\d{6}/.exec(outbox.filter((m) => m.to === to).at(-1)!.text)![0];
export async function signup(email: string, organizationName?: string) {
  const c = client(); await c.post("/auth/register", { name: email.split("@")[0]!, email, password: "correct horse", organizationName });
  const r = await c.post("/auth/verify", { email, code: lastCode(email) }); return { ...c, user: r.data };
}
export async function putPart(c: Agent, url: string, body: Buffer) { return c.agent.put(url).set("content-type", "application/octet-stream").send(body); }
export async function upload(c: Agent, eventId: string, name: string, mime: string, albumId?: string, data = fixture(name)) {
  const s = await c.post(`/events/${eventId}/uploads`, { filename: name, size: data.length, mime, albumId });
  if (s.status !== 201) return s;
  for (const p of s.data.parts) await putPart(c, p.url, data.subarray((p.n - 1) * s.data.partSize, p.n * s.data.partSize));
  const r = await c.post(`/uploads/${s.data.id}/complete`); await idle(); return r;
}

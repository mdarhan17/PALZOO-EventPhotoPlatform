import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import sharp from "sharp";
import yauzl from "yauzl";
import { measure } from "../src/services/pipeline";
import { Consent, FaceEmbedding, MediaAsset, Session } from "../src/models";
import { findHighlights } from "../src/services/highlights";
import { reelPool, spread } from "../src/services/reel";
import { idle } from "../src/services/queue";
import { sealVector, openVector } from "../src/lib/crypto";
import { client, connect, disconnect, fixture, lastCode, putPart, signup, upload } from "./helpers";

let owner: Awaited<ReturnType<typeof signup>>, rival: typeof owner, shooter: typeof owner, ev: any, main: any, album: any;
const guest = async (token: string, name = "Guest", password?: string) => { const c = client(); const r = await c.post(`/qr/open/${token}`, { name, password }); return { ...c, entered: r }; };
beforeAll(async () => {
  await connect();
  owner = await signup("owner@a.test", "Studio A"); rival = await signup("owner@b.test", "Studio B"); shooter = await signup("shooter@a.test");
  const org = owner.user.orgs[0].id;
  const e = await owner.post("/events", { organizationId: org, title: "Meera & Arjun", category: "WEDDING", startsAt: "2026-12-20", albums: ["Haldi", "Reception"] });
  ev = (await owner.get(`/events/${e.data.id}`)).data; album = ev.albums[0]; main = (await owner.get(`/events/${ev.id}/qr`)).data[0];
});
afterAll(disconnect);

describe("accounts", () => {
  it("blocks sign-in until the email is confirmed", async () => {
    const c = client(); await c.post("/auth/register", { name: "New", email: "new@a.test", password: "correct horse" });
    expect((await c.post("/auth/login", { email: "new@a.test", password: "correct horse" })).error.code).toBe("EMAIL_UNVERIFIED");
    for (let i = 0; i < 5; i++) expect((await c.post("/auth/verify", { email: "new@a.test", code: "000000" })).status).toBe(400);
    expect((await c.post("/auth/verify", { email: "new@a.test", code: lastCode("new@a.test") })).status).toBe(400); // locked out after five guesses
  });
  it("won't let a second sign-up swap the password under someone's email", async () => {
    const email = "victim@a.test", victim = client(), attacker = client();
    await victim.post("/auth/register", { name: "Victim", email, password: "the real password" }); const real = lastCode(email);
    await attacker.post("/auth/register", { name: "Mallory", email, password: "attacker password" }); const planted = lastCode(email);
    expect((await victim.post("/auth/verify", { email, code: planted })).status).toBe(400); // the attacker's code is useless in the victim's browser
    expect((await client().post("/auth/verify", { email, code: real })).status).toBe(400); // and a code alone is useless elsewhere
    expect((await victim.post("/auth/verify", { email, code: real })).data.name).toBe("Victim");
    expect((await client().post("/auth/login", { email, password: "attacker password" })).status).toBe(401);
    expect((await client().post("/auth/login", { email, password: "the real password" })).status).toBe(200);
    expect((await attacker.post("/auth/verify", { email, code: planted })).status).toBe(400);
  });
  it("lets someone who closed the tab finish signing up later", async () => {
    const email = "later@a.test"; await client().post("/auth/register", { name: "Later", email, password: "correct horse" });
    const c = client(); expect((await c.post("/auth/login", { email, password: "correct horse" })).error.code).toBe("EMAIL_UNVERIFIED"); expect((await c.post("/auth/verify", { email, code: lastCode(email) })).status).toBe(200);
  });
  it("rotates refresh tokens and kills the family when an old one is replayed", async () => {
    const c = client(), first = await c.post("/auth/login", { email: "owner@a.test", password: "correct horse" });
    const old = (first.res.headers["set-cookie"] as unknown as string[]).find((x) => x.startsWith("pz_rt"))!.split(";")[0]!;
    expect((await c.post("/auth/refresh")).status).toBe(200);
    await Session.updateMany({ usedAt: { $exists: true } }, { usedAt: new Date(Date.now() - 60e3) });
    const thief = client(); const r = await thief.agent.post("/api/auth/refresh").set("x-palzoo-client", "web").set("Cookie", old);
    expect(r.status).toBe(401); expect((await c.post("/auth/refresh")).status).toBe(401);
  });
  it("refuses writes without the client header", async () => { expect((await owner.agent.post("/api/organizations").send({ name: "Forged" })).body.error.code).toBe("CSRF"); });
  it("does not reveal whether an email exists", async () => { const c = client(); expect((await c.post("/auth/forgot", { email: "nobody@x.test" })).data).toEqual((await c.post("/auth/forgot", { email: "owner@b.test" })).data); });
});

describe("tenant isolation", () => {
  it("keeps another studio out of every event endpoint", async () => {
    const m = (await upload(owner, ev.id, "coffee.jpg", "image/jpeg", album.id)).data.id;
    for (const p of [`/events/${ev.id}`, `/events/${ev.id}/media`, `/events/${ev.id}/qr`, `/events/${ev.id}/people`, `/events/${ev.id}/analytics`, `/events/${ev.id}/approvals`, `/media/${m}`, `/organizations/${ev.organizationId}`, `/admin/audit?org=${ev.organizationId}`, "/admin/overview"]) expect([p, (await rival.get(p)).status]).toEqual([p, 403]);
    expect((await rival.patch(`/events/${ev.id}`, { title: "Mine" })).status).toBe(403);
    expect((await rival.del(`/media/${m}`)).status).toBe(403);
    expect((await rival.post(`/media/${m}/download`)).status).toBe(403);
    expect((await rival.post("/events", { organizationId: ev.organizationId, title: "Sneaky", category: "CONCERT", startsAt: "2026-12-20" })).status).toBe(403);
    expect((await client().get(`/events/${ev.id}`)).status).toBe(401);
  });
  it("lets a photographer in only once assigned, without organiser powers", async () => {
    expect((await owner.post(`/organizations/${ev.organizationId}/members`, { email: "shooter@a.test", role: "PHOTOGRAPHER" })).status).toBe(201);
    expect((await shooter.get(`/events/${ev.id}`)).status).toBe(403);
    await owner.post(`/events/${ev.id}/photographers`, { userId: shooter.user.id });
    expect((await shooter.get(`/events/${ev.id}`)).data.role).toBe("PHOTOGRAPHER");
    expect((await shooter.get(`/events/${ev.id}/qr`)).status).toBe(403);
    expect((await shooter.del(`/events/${ev.id}`)).status).toBe(403);
  });
});

describe("uploads and media", () => {
  it("resumes a multipart upload and keeps the original byte for byte", async () => {
    const data = Buffer.concat([fixture("portrait.jpg"), Buffer.alloc(9 * 1024 * 1024, 7)]); // JPEG with a long tail, two parts
    const s = await shooter.post(`/events/${ev.id}/uploads`, { filename: "big one.jpg", size: data.length, mime: "image/jpeg" });
    expect(s.data.parts).toHaveLength(2);
    await putPart(shooter, s.data.parts[0].url, data.subarray(0, s.data.partSize));
    expect((await shooter.post(`/uploads/${s.data.id}/complete`)).error.code).toBe("INCOMPLETE");
    expect((await owner.get(`/uploads/${s.data.id}`)).status).toBe(404); // not your upload
    const again = (await shooter.get(`/uploads/${s.data.id}`)).data;
    expect(again.done).toEqual([1]); expect(again.parts.map((p: any) => p.n)).toEqual([2]);
    await putPart(shooter, again.parts[0].url, data.subarray(s.data.partSize));
    const id = (await shooter.post(`/uploads/${s.data.id}/complete`)).data.id; await idle();
    const m = (await owner.get(`/media/${id}`)).data; expect(m.status).toBe("READY"); expect(m.thumbUrl).toBeTruthy();
    const d = (await owner.post(`/media/${id}/download`)).data, got = await owner.agent.get(d.url).buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on("data", (x) => c.push(x)); r.on("end", () => cb(null, Buffer.concat(c))); });
    expect(Buffer.compare(got.body, data)).toBe(0);
    expect((await client().agent.get(d.url.replace(/sig=[^&]+/, "sig=forged"))).status).toBe(403);
  });
  it("rejects a file whose contents are not what it claims", async () => {
    const r = await upload(owner, ev.id, "fake.jpg", "image/jpeg", undefined, Buffer.from("<script>alert(1)</script>"));
    const m = (await owner.get(`/media/${r.data.id}`)).data; expect(m.status).toBe("FAILED"); expect(m.thumbUrl).toBeNull();
    expect((await owner.post(`/events/${ev.id}/uploads`, { filename: "x.exe", size: 5, mime: "application/x-msdownload" })).status).toBe(415);
    await owner.del(`/media/${r.data.id}`);
  });
  it("makes a playable preview and poster for video", async () => { const m = (await owner.get(`/media/${(await upload(owner, ev.id, "clip.mp4", "video/mp4")).data.id}`)).data; expect(m.duration).toBeCloseTo(4, 0); expect(m.previewUrl).toMatch(/\.mp4/); });
  it("flags blurred photos and leaves sharp ones alone", async () => {
    for (const f of ["coffee.jpg", "portrait.jpg"]) { const sharpOne = await measure(fixture(f)), soft = await measure(await sharp(fixture(f)).blur(6).jpeg().toBuffer()); expect([f, sharpOne.blurry, soft.blurry]).toEqual([f, false, true]); expect(soft.score).toBeLessThan(sharpOne.score); }
  });
  it("spots exact duplicates", async () => { const m = (await owner.get(`/media/${(await upload(owner, ev.id, "coffee.jpg", "image/jpeg")).data.id}`)).data; expect(m.quality.duplicateOf).toBeTruthy(); });
  it("pages without gaps or repeats", async () => {
    const seen: string[] = []; let cursor: string | null = "";
    do { const r: any = (await owner.get(`/events/${ev.id}/media?limit=2${cursor ? `&cursor=${cursor}` : ""}`)).data; seen.push(...r.items.map((i: any) => i.id)); cursor = r.nextCursor; } while (cursor);
    expect(new Set(seen).size).toBe(seen.length); expect(seen.length).toBe(await MediaAsset.countDocuments({ eventId: ev.id }));
  });
});

describe("ZIP download", () => {
  const unzip = (b: Buffer) => new Promise<Record<string, Buffer>>((ok, no) => yauzl.fromBuffer(b, { lazyEntries: true }, (e, z) => { if (e) return no(e); const out: Record<string, Buffer> = {}; z.on("entry", (x) => z.openReadStream(x, (er, s) => { if (er) return no(er); const c: Buffer[] = []; s.on("data", (d) => c.push(d)).on("end", () => { out[x.fileName] = Buffer.concat(c); z.readEntry(); }); })); z.on("end", () => ok(out)); z.readEntry(); }));
  const grab = async (c: { agent: any }, q = "") => { const r = await c.agent.get(`/api/events/${ev.id}/zip${q}`).buffer(true).parse((x: any, cb: any) => { const p: Buffer[] = []; x.on("data", (d: Buffer) => p.push(d)); x.on("end", () => cb(null, Buffer.concat(p))); }); return { status: r.status, body: r.body as Buffer }; };
  it("holds untouched originals, in album folders, with unique names", async () => {
    const info = (await owner.get(`/events/${ev.id}/zip/info`)).data, files = await unzip((await grab(owner)).body), names = Object.keys(files);
    expect(names.length).toBe(info.files); expect(Object.values(files).reduce((n, b) => n + b.length, 0)).toBe(info.bytes);
    expect(names).toContain("Haldi/coffee.jpg"); expect(Buffer.compare(files["Haldi/coffee.jpg"]!, fixture("coffee.jpg"))).toBe(0);
  });
  it("gives album guests their album only, and nobody else anything", async () => {
    const q = (await owner.post(`/events/${ev.id}/qr`, { label: "Zip", albumId: album.id })).data, g = await guest(q.token);
    expect(Object.keys(await unzip((await grab(g)).body)).every((n) => n.startsWith("Haldi/"))).toBe(true);
    expect((await grab(rival)).status).toBe(403); expect((await grab(client())).status).toBe(401);
    await owner.patch(`/events/${ev.id}`, { settings: { guestDownload: false } }); expect((await grab(g)).status).toBe(403); await owner.patch(`/events/${ev.id}`, { settings: { guestDownload: true } });
  });
});

describe("video highlights", () => {
  let vid: string;
  it("finds the loud, moving stretch and nothing in a flat video", async () => {
    vid = (await upload(owner, ev.id, "lively.mp4", "video/mp4")).data.id; const hs = (await owner.get(`/media/${vid}`)).data.highlights;
    expect(hs.length).toBeGreaterThan(0); expect(hs[0].start).toBeGreaterThanOrEqual(9); expect(hs[0].end).toBeLessThanOrEqual(17);
    const f = "/tmp/palzoo-flat.mp4"; execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "color=gray:s=320x180:d=20", "-pix_fmt", "yuv420p", f]); expect(await findHighlights(f, 20)).toEqual([]);
  });
  it("makes a reel that waits for approval, and won't feed a reel into the next one", async () => {
    expect((await rival.post(`/events/${ev.id}/reels`, { seconds: 20 })).status).toBe(403); expect((await owner.post(`/events/${ev.id}/reels`, { seconds: 20, albumId: album.id })).error.code).toBe("TOO_FEW");
    expect((await shooter.post(`/events/${ev.id}/reels`, { seconds: 20 })).status).toBe(201); await idle();
    const r = (await owner.get(`/events/${ev.id}/reels`)).data[0]; expect(r).toMatchObject({ status: "READY", seconds: 20 }); expect(r.media.moderation).toBe("PENDING"); expect(r.media.duration).toBeGreaterThan(6); expect(r.media.duration).toBeLessThanOrEqual(21); expect(r.clips).toBeGreaterThan(0); expect(r.photos).toBeGreaterThan(0);
    const g = await guest(main.token); expect((await g.get(`/media/${r.media.id}`)).status).toBe(404); expect((await g.get(`/events/${ev.id}/reels`)).status).toBe(403);
    await owner.post(`/events/${ev.id}/moderate`, { ids: [r.media.id], moderation: "APPROVED" }); expect((await g.get(`/media/${r.media.id}`)).status).toBe(200); expect(await MediaAsset.countDocuments({ ...reelPool(ev.id), _id: r.media.id })).toBe(0);
    await owner.del(`/reels/${r.id}`); expect((await owner.get(`/media/${r.media.id}`)).status).toBe(404);
  });
  it("spreads picks across the event", () => { const x = Array.from({ length: 100 }, (_, i) => ({ at: i, score: i < 10 ? 100 : i % 7 })); const p = spread(x, 10); expect(p).toHaveLength(10); expect(p.filter((i) => i.at < 10)).toHaveLength(1); });
});

describe("QR access", () => {
  it("admits guests, holds their uploads for approval, and hides team-only data", async () => {
    const g = await guest(main.token, "Ravi"); expect(g.entered.status).toBe(201);
    const up = await upload(g, ev.id, "portrait.jpg", "image/jpeg"); expect(up.data.moderation).toBe("PENDING");
    expect((await g.get(`/events/${ev.id}/media`)).data.items.some((i: any) => i.id === up.data.id)).toBe(false);
    await owner.post(`/events/${ev.id}/moderate`, { ids: [up.data.id], moderation: "APPROVED" });
    const item = (await g.get(`/events/${ev.id}/media`)).data.items.find((i: any) => i.id === up.data.id); expect(item).toBeTruthy(); expect(item.quality).toBeUndefined();
    expect((await g.get(`/events/${ev.id}/analytics`)).status).toBe(403);
  });
  it("limits an album code to that album", async () => {
    const q = (await owner.post(`/events/${ev.id}/qr`, { label: "Haldi table", albumId: album.id })).data, g = await guest(q.token);
    const items = (await g.get(`/events/${ev.id}/media`)).data.items; expect(items.length).toBeGreaterThan(0); expect(items.every((i: any) => i.albumId === album.id)).toBe(true);
    const other = await MediaAsset.findOne({ eventId: ev.id, albumId: null }); expect((await g.get(`/media/${other!.id}`)).status).toBe(404);
  });
  it("cuts off existing guests when their code is replaced", async () => {
    const q = (await owner.post(`/events/${ev.id}/qr`, { label: "Leaked" })).data, g = await guest(q.token); expect((await g.get(`/events/${ev.id}`)).status).toBe(200);
    const n = (await owner.post(`/qr/${q.id}/regenerate`)).data; expect((await g.get(`/events/${ev.id}`)).error.code).toBe("QR_REVOKED"); expect((await client().get(`/qr/open/${q.token}`)).status).toBe(410);
    expect((await guest(n.token)).entered.status).toBe(201);
  });
  it("asks for the event password and shows nothing before it", async () => {
    await owner.patch(`/events/${ev.id}`, { password: "haldi2026", location: "Bekal Fort" });
    const o = (await client().get(`/qr/open/${main.token}`)).data; expect(o).toMatchObject({ needsPassword: true, coverUrl: null, location: "" });
    expect((await guest(main.token, "A", "nope")).entered.status).toBe(403); expect((await guest(main.token, "A", "haldi2026")).entered.status).toBe(201);
    await owner.patch(`/events/${ev.id}`, { password: null });
  });
  it("prints a PDF poster", async () => { const r = await owner.agent.get(`/api/qr/${main.id}/poster`); expect(r.headers["content-type"]).toContain("pdf"); });
});

describe("sharing and review", () => {
  it("shares only what was picked, and stops when revoked", async () => {
    const ids = (await owner.get(`/events/${ev.id}/media?type=IMAGE`)).data.items.map((i: any) => i.id), s = (await owner.post(`/events/${ev.id}/shares`, { mediaIds: [ids[0]], hours: 1, allowDownload: false })).data, tok = s.url.split("/s/")[1], c = client();
    expect((await c.get(`/shares/open/${tok}`)).data.items).toHaveLength(1);
    expect((await c.post(`/shares/open/${tok}/${ids[0]}/download`)).status).toBe(403);
    expect((await rival.del(`/shares/${s.id}`)).status).toBe(404);
    await owner.del(`/shares/${s.id}`); expect((await c.get(`/shares/open/${tok}`)).status).toBe(410);
  });
  it("runs a client review round trip", async () => {
    const cl = await signup("client@x.test"); await owner.post(`/events/${ev.id}/guests`, { email: "client@x.test", isClient: true });
    const id = (await owner.get(`/events/${ev.id}/media?type=IMAGE`)).data.items[0].id; await shooter.post(`/events/${ev.id}/approvals`, { mediaIds: [id] });
    const row = (await cl.get(`/events/${ev.id}/approvals`)).data[0]; expect((await shooter.patch(`/approvals/${row.id}`, { status: "APPROVED" })).status).toBe(403);
    await cl.patch(`/approvals/${row.id}`, { status: "CHANGES_REQUESTED", note: "Warmer, please" });
    expect((await shooter.get("/notifications")).data.items[0].body).toBe("Warmer, please");
  });
});

describe("face search", () => {
  it("encrypts templates", () => { const s = sealVector([0.5, -0.25]); expect(s.includes(Buffer.from(new Float32Array([0.5, -0.25]).buffer))).toBe(false); expect([...openVector(s)]).toEqual([0.5, -0.25]); });
  it("is off by default and stores no templates", async () => { expect((await owner.get(`/events/${ev.id}/face`)).status).toBe(403); expect(await FaceEmbedding.countDocuments()).toBe(0); });
  it.skipIf(process.env.TEST_AI_URL)("says so when the AI service is missing", async () => {
    await owner.patch(`/events/${ev.id}`, { settings: { faceSearch: true } }); await owner.post(`/events/${ev.id}/face/consent`, { accept: true });
    const r = await owner.agent.post(`/api/events/${ev.id}/face/search`).set("x-palzoo-client", "web").attach("selfie", fixture("selfie.jpg"), "s.jpg"); expect(r.status).toBe(503); expect(r.body.error.code).toBe("AI_UNAVAILABLE");
    expect((await owner.get(`/events/${ev.id}/search?q=stage`)).status).toBe(503);
  });
  it.runIf(process.env.TEST_AI_URL)("matches with consent, stays private, and deletes on request", async () => {
    await owner.patch(`/events/${ev.id}`, { settings: { faceSearch: true } }); await idle(); expect(await FaceEmbedding.countDocuments({ kind: "MEDIA" })).toBeGreaterThan(0);
    const g = await guest(main.token, "Eileen"), h = await guest(main.token, "Other"), send = (f: string) => g.agent.post(`/api/events/${ev.id}/face/search`).set("x-palzoo-client", "web").attach("selfie", fixture(f), "s.jpg");
    expect((await send("selfie.jpg")).body.error.code).toBe("CONSENT_REQUIRED");
    await g.post(`/events/${ev.id}/face/consent`, { accept: true, retentionDays: 7 });
    expect((await send("coffee.jpg")).body.error.code).toBe("NO_FACE");
    expect((await send("selfie.jpg")).body.data.candidates).toBeGreaterThan(0);
    const mine = (await g.get(`/events/${ev.id}/face/matches`)).data; expect(mine.length).toBeGreaterThan(0); expect(mine.every((m: any) => m.filename !== "coffee.jpg")).toBe(true); expect(JSON.stringify(mine)).not.toMatch(/template|embedding/);
    expect((await h.get(`/events/${ev.id}/face/matches`)).data).toEqual([]); expect((await h.patch(`/face/matches/${mine[0].match.id}`, { status: "REJECTED" })).status).toBe(404);
    await g.patch(`/face/matches/${mine[0].match.id}`, { status: "REJECTED" }); await send("selfie.jpg");
    expect((await g.get(`/events/${ev.id}/face/matches`)).data).toHaveLength(mine.length - 1); // "not me" sticks
    await g.del(`/events/${ev.id}/face`); expect(await FaceEmbedding.countDocuments({ kind: "SELFIE" })).toBe(0); expect((await g.get(`/events/${ev.id}/face/matches`)).data).toEqual([]);
    const p = await signup("many@x.test"), many = (ids: string[], accept = "true") => p.agent.post("/api/face/search").set("x-palzoo-client", "web").field("accept", accept).field("eventIds", ids.join(",")).field("retentionDays", "7").attach("selfie", fixture("selfie.jpg"), "s.jpg");
    const mk = async (title: string, face: boolean) => { const id = (await owner.post("/events", { organizationId: ev.organizationId, title, category: "CONCERT", startsAt: "2026-12-21", settings: { faceSearch: face } })).data.id; await upload(owner, id, "portrait.jpg", "image/jpeg"); return { id, qr: (await owner.get(`/events/${id}/qr`)).data[0].token }; };
    const two = await mk("Second", true), off = await mk("Face off", false).catch((e) => { throw e; });
    await p.post(`/qr/open/${main.token}`, { name: "x" }); await p.post(`/qr/open/${off.qr}`, { name: "x" });
    expect((await p.get("/face/events")).data.events.map((e: any) => e.id)).toEqual([ev.id]); // not the event never joined, nor the one with face search off
    expect((await many([ev.id, two.id])).status).toBe(403); expect(await Consent.countDocuments({ subject: `u:${p.user.id}` })).toBe(0); // refused before anything was processed
    await p.post(`/qr/open/${two.qr}`, { name: "x" }); expect((await many([ev.id, two.id], "false")).status).toBe(400); expect((await client().get("/face/events")).status).toBe(401);
    const done = (await many([ev.id, two.id])).body.data; expect(done.events).toHaveLength(2); expect(done.events.every((e: any) => e.candidates > 0)).toBe(true); expect(await Consent.countDocuments({ subject: `u:${p.user.id}`, withdrawnAt: { $exists: false } })).toBe(2);
    expect((await p.get("/memories?scope=me")).data.groups).toHaveLength(2);
    await p.del("/users/me/biometrics"); expect(await FaceEmbedding.countDocuments({ subject: `u:${p.user.id}` })).toBe(0); await owner.del(`/events/${two.id}`); await owner.del(`/events/${off.id}`);
    await owner.patch(`/events/${ev.id}`, { settings: { faceSearch: false } }); expect(await FaceEmbedding.countDocuments()).toBe(0);
  });
});

it("deletes an event with everything in it", async () => { await owner.del(`/events/${ev.id}`); expect(await MediaAsset.countDocuments()).toBe(0); expect((await owner.get(`/events/${ev.id}`)).status).toBe(404); expect((await owner.get(`/organizations/${ev.organizationId}`)).data.storageBytes).toBe(0); });

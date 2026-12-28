/** Exercises the S3 driver against any S3-compatible endpoint: S3_ENDPOINT=http://127.0.0.1:5055 S3_BUCKET=test npx tsx test/s3.check.ts */
import fs from "node:fs"; import assert from "node:assert/strict";
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { config } from "../src/config"; import { S3Storage } from "../src/storage/s3";
async function main() {
  await new S3Client({ region: config.S3_REGION, endpoint: config.S3_ENDPOINT, forcePathStyle: true }).send(new CreateBucketCommand({ Bucket: config.S3_BUCKET!, CreateBucketConfiguration: { LocationConstraint: config.S3_REGION as never } })).catch(() => {});
  const s = new S3Storage(), key = "orgs/a/x.jpg", a = Buffer.alloc(8 * 1024 * 1024, 1), b = Buffer.from("tail"), id = await s.createMultipart(key, "image/jpeg");
  const put = async (n: number, body: Buffer) => assert.equal((await fetch(await s.partUrl(key, id, n), { method: "PUT", body: new Uint8Array(body) })).status, 200);
  await put(1, a); assert.deepEqual((await s.listParts(key, id)).map((p) => [p.n, p.size]), [[1, a.length]]); await put(2, b); await s.completeMultipart(key, id, await s.listParts(key, id));
  const r = await fetch(await s.signedGet(key, { downloadAs: "photo é.jpg" })); assert.match(r.headers.get("content-disposition") ?? "", /attachment/); assert.ok(Buffer.from(await r.arrayBuffer()).equals(Buffer.concat([a, b])));
  await s.fetchTo(key, "/tmp/s3check"); assert.equal(fs.statSync("/tmp/s3check").size, a.length + 4); await s.put("t.webp", Buffer.from("x"), "image/webp"); await s.remove([key, "t.webp"]); assert.ok((await fetch(await s.signedGet(key))).status >= 400); console.log("S3 driver OK");
}
void main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });

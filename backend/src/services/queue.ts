import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import { config } from "../config";
import { log } from "../lib/logger";
import { UploadSession } from "../models";
import { storage } from "../storage";
import { makeReel } from "./reel";
import { processMedia, reindexEventFaces } from "./pipeline";

type Job = { name: "media" | "reindex" | "reel"; id: string };
const handle = (j: Job) => (j.name === "media" ? processMedia(j.id) : j.name === "reel" ? makeReel(j.id) : reindexEventFaces(j.id));
const connection = config.REDIS_URL ? new Redis(config.REDIS_URL, { maxRetriesPerRequest: null }) : null;
const queue = connection ? new Queue("palzoo", { connection: connection as any, defaultJobOptions: { attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: 500, removeOnFail: 2000 } }) : null;

/* Without Redis, jobs run one at a time in this process. Fine for development; lost on restart. */
let chain: Promise<unknown> = Promise.resolve();
export async function enqueue(name: Job["name"], id: string) {
  if (queue) { await queue.add(name, { name, id }); return; }
  chain = chain.then(() => handle({ name, id })).catch((e) => log.warn(`${name} ${id}: ${e.message}`));
}
export const idle = () => chain;
export function startWorker() {
  if (connection) new Worker("palzoo", (j) => handle(j.data as Job), { connection: connection.duplicate() as any, concurrency: 2 }).on("failed", (j, e) => log.warn(`job ${j?.id} failed: ${e.message}`));
  setInterval(() => void sweepUploads().catch((e) => log.warn(e.message)), 3600_000).unref();
}
/** Abandoned multipart uploads cost money until aborted. */
export async function sweepUploads() {
  for (const u of await UploadSession.find({ status: "OPEN", expiresAt: { $lt: new Date() } }).limit(500)) {
    await storage.abortMultipart(u.key!, u.storageUploadId!).catch(() => {});
    u.status = "ABORTED"; await u.save();
  }
}

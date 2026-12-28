import { config } from "../config";
import { LocalStorage } from "./local";
import { S3Storage } from "./s3";
import type { Readable } from "node:stream";

export interface Part { n: number; etag: string; size: number }
/** Everything the product needs from object storage. Swapping S3 for local disk changes nothing above this line. */
export interface Storage {
  createMultipart(key: string, mime: string): Promise<string>;
  partUrl(key: string, uploadId: string, n: number): Promise<string>;
  listParts(key: string, uploadId: string): Promise<Part[]>;
  completeMultipart(key: string, uploadId: string, parts: Part[]): Promise<void>;
  abortMultipart(key: string, uploadId: string): Promise<void>;
  signedGet(key: string, opts?: { downloadAs?: string }): Promise<string>;
  put(key: string, body: Buffer | { file: string }, mime: string): Promise<void>;
  read(key: string): Promise<Readable>;
  fetchTo(key: string, file: string): Promise<void>;
  remove(keys: string[]): Promise<void>;
}
export const storage: Storage = config.STORAGE_DRIVER === "s3" ? new S3Storage() : new LocalStorage();

/** Originals are written once and never touched again. Derivatives live under their own prefixes. */
export const keys = {
  original: (org: string, ev: string, media: string, filename: string) => `orgs/${org}/events/${ev}/original/${media}/${filename.replace(/[^\w.\-]+/g, "_").slice(-120)}`,
  thumb: (org: string, ev: string, media: string) => `orgs/${org}/events/${ev}/thumbs/${media}.webp`,
  preview: (org: string, ev: string, media: string) => `orgs/${org}/events/${ev}/processed/${media}.webp`,
  video: (org: string, ev: string, media: string) => `orgs/${org}/events/${ev}/previews/${media}.mp4`,
};

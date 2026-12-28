import crypto from "node:crypto";
import { config } from "../config";
export const sha256 = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString("base64url");
export const otp = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
export const hmac = (s: string) => crypto.createHmac("sha256", config.JWT_SECRET).update(s).digest("base64url");
export const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const key = () => Buffer.from(config.BIOMETRIC_KEY, "hex");
/** Face templates are AES-256-GCM encrypted before they reach MongoDB. Layout: iv(12) | tag(16) | data */
export function sealVector(v: number[]): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(Buffer.from(new Float32Array(v).buffer)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function openVector(sealed: Buffer): Float32Array {
  const d = crypto.createDecipheriv("aes-256-gcm", key(), sealed.subarray(0, 12));
  d.setAuthTag(sealed.subarray(12, 28));
  const out = Buffer.concat([d.update(sealed.subarray(28)), d.final()]);
  return new Float32Array(new Uint8Array(out).buffer);
}
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; na += a[i]! ** 2; nb += b[i]! ** 2; }
  return dot / (Math.sqrt(na * nb) || 1);
}

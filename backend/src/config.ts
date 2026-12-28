import "dotenv/config";
import { z } from "zod";
import path from "node:path";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");
const blank = (v: unknown) => (v === "" ? undefined : v);
const opt = z.preprocess(blank, z.string().optional());

const env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:5173"),
  API_ORIGIN: z.string().default("http://localhost:4000"),
  MONGODB_URI: z.string().default("mongodb://127.0.0.1:27017/palzoo"),
  REDIS_URL: opt,
  RUN_WORKER_IN_API: z.preprocess(blank, z.enum(["true", "false"]).default("true")).transform((v) => v === "true"),
  JWT_SECRET: z.string().default("dev-only-jwt-secret-change-me"),
  /** 32 bytes, hex. Encrypts face templates at rest. */
  BIOMETRIC_KEY: z.string().regex(/^[a-f\d]{64}$/i).default("0".repeat(64)),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  LOCAL_STORAGE_DIR: z.string().default(path.resolve(process.cwd(), ".storage")),
  S3_BUCKET: opt, S3_REGION: z.preprocess(blank, z.string().default("ap-south-1")), S3_ENDPOINT: opt,
  CLOUDFRONT_URL: opt, CLOUDFRONT_KEY_PAIR_ID: opt, CLOUDFRONT_PRIVATE_KEY: opt,
  SIGNED_URL_TTL: z.coerce.number().default(900),
  SMTP_URL: opt, MAIL_FROM: z.string().default("PALZOO <no-reply@palzoo.local>"),
  AI_SERVICE_URL: opt, AI_SERVICE_TOKEN: z.string().default("dev-ai-token"),
  FACE_THRESHOLD: z.coerce.number().default(0.4),
  FACE_CONFIDENT: z.coerce.number().default(0.55),
  SEARCH_MIN_SCORE: z.coerce.number().default(0.2),
  VIDEO_SAMPLE_SECONDS: z.coerce.number().default(3),
  VIDEO_MAX_SAMPLES: z.coerce.number().default(60),
  COOKIE_SECURE: bool,
}).parse(process.env);

if (env.NODE_ENV === "production") {
  const weak = [env.JWT_SECRET.startsWith("dev-") && "JWT_SECRET", /^0+$/.test(env.BIOMETRIC_KEY) && "BIOMETRIC_KEY", env.AI_SERVICE_TOKEN.startsWith("dev-") && "AI_SERVICE_TOKEN", !env.COOKIE_SECURE && "COOKIE_SECURE=true", !env.SMTP_URL && "SMTP_URL"].filter(Boolean);
  if (weak.length) throw new Error(`Refusing to start in production. Set: ${weak.join(", ")}`);
}
export const config = env;
export const isProd = env.NODE_ENV === "production";

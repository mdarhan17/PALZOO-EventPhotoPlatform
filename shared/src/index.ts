import { z } from "zod";

/* ---------- Roles ---------- */
export const ORG_ROLES = ["OWNER", "MANAGER", "PHOTOGRAPHER"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export type EventRole = "ADMIN" | OrgRole | "PARTICIPANT";

/** Everything a person can be allowed to do inside one event. */
export type Capability = "view" | "upload" | "download" | "face" | "manage" | "team" | "review" | "guestbook";

export const EVENT_CATEGORIES = [
  "WEDDING", "BIRTHDAY", "COLLEGE", "CORPORATE", "CONCERT", "FAMILY", "SPORTS", "PRIVATE",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export const CATEGORY_LABEL: Record<EventCategory, string> = {
  WEDDING: "Wedding", BIRTHDAY: "Birthday", COLLEGE: "College festival", CORPORATE: "Corporate event",
  CONCERT: "Concert", FAMILY: "Family function", SPORTS: "Sports event", PRIVATE: "Private party",
};
export const ALBUM_SUGGESTIONS: Record<EventCategory, string[]> = {
  WEDDING: ["Haldi", "Mehendi", "Sangeet", "Wedding", "Reception"],
  BIRTHDAY: ["Cake", "Games", "Family"],
  COLLEGE: ["Inauguration", "Stage", "Backstage", "Crowd"],
  CORPORATE: ["Keynote", "Panels", "Networking"],
  CONCERT: ["Opening act", "Main set", "Crowd"],
  FAMILY: ["Pooja", "Lunch", "Family"],
  SPORTS: ["Warm-up", "Match", "Prize giving"],
  PRIVATE: ["Party"],
};

/* ---------- Media limits ---------- */
export const PART_SIZE = 8 * 1024 * 1024; // S3 minimum is 5 MB for all but the last part
export const MEDIA_TYPES: Record<string, { kind: "IMAGE" | "VIDEO"; maxBytes: number }> = {
  "image/jpeg": { kind: "IMAGE", maxBytes: 100e6 },
  "image/png": { kind: "IMAGE", maxBytes: 100e6 },
  "image/webp": { kind: "IMAGE", maxBytes: 100e6 },
  "image/heic": { kind: "IMAGE", maxBytes: 100e6 },
  "image/heif": { kind: "IMAGE", maxBytes: 100e6 },
  "video/mp4": { kind: "VIDEO", maxBytes: 10e9 },
  "video/quicktime": { kind: "VIDEO", maxBytes: 10e9 },
};
export const ACCEPT = [...Object.keys(MEDIA_TYPES), ".heic", ".heif", ".mov"].join(",");

/* ---------- Plans (billing-ready, no payment provider wired) ---------- */
export const PLANS = {
  STARTER: { label: "Starter", storageBytes: 10e9, events: 3 },
  STUDIO: { label: "Studio", storageBytes: 500e9, events: 50 },
  HOUSE: { label: "House", storageBytes: 5e12, events: 1000 },
} as const;
export type PlanKey = keyof typeof PLANS;

/* ---------- Request schemas ---------- */
const id = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
const password = z.string().min(8, "Use at least 8 characters").max(72);
const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email"));
const code = z.string().regex(/^\d{6}$/, "Enter the 6-digit code");

export const S = {
  id,
  register: z.object({
    name: z.string().trim().min(2, "Enter your name").max(80), email, password,
    organizationName: z.string().trim().min(2).max(80).optional(),
  }),
  login: z.object({ email, password: z.string().min(1).max(72) }),
  verify: z.object({ email, code }),
  emailOnly: z.object({ email }),
  reset: z.object({ email, code, password }),
  profile: z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).optional(), bio: z.string().max(300).optional() }).partial(),
  deleteAccount: z.object({ password: z.string().min(1) }),

  org: z.object({ name: z.string().trim().min(2).max(80) }),
  member: z.object({ email, role: z.enum(["MANAGER", "PHOTOGRAPHER"]) }),

  event: z.object({
    organizationId: id,
    title: z.string().trim().min(2, "Give the event a name").max(120),
    description: z.string().max(2000).default(""),
    category: z.enum(EVENT_CATEGORIES),
    startsAt: z.coerce.date(),
    location: z.string().max(200).default(""),
    expiresAt: z.coerce.date().nullish(),
    password: z.string().min(4).max(64).optional(),
    albums: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    settings: z.object({
      guestUpload: z.boolean(), guestDownload: z.boolean(), requireApproval: z.boolean(),
      faceSearch: z.boolean(), guestbook: z.boolean(),
    }).partial().default({}),
  }),
  album: z.object({ name: z.string().trim().min(1).max(60) }),
  invite: z.object({ email, isClient: z.boolean().default(false) }),
  assign: z.object({ userId: id }),

  qr: z.object({ label: z.string().trim().min(1).max(60), albumId: id.nullish(), expiresAt: z.coerce.date().nullish() }),
  qrEnter: z.object({ name: z.string().trim().min(1, "Tell us your name").max(60), password: z.string().max(64).optional() }),

  upload: z.object({ filename: z.string().min(1).max(200), size: z.number().int().positive(), mime: z.string(), albumId: id.nullish() }),
  mediaQuery: z.object({
    album: id.optional(), type: z.enum(["IMAGE", "VIDEO"]).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(),
    uploader: id.optional(), favorites: z.enum(["1"]).optional(), best: z.enum(["1"]).optional(), hideFlagged: z.enum(["1"]).optional(),
    moderation: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
    cursor: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(40),
  }),
  mediaPatch: z.object({ albumId: id.nullish(), moderation: z.enum(["APPROVED", "REJECTED"]).optional(), caption: z.string().max(300).optional() }),
  bulkModerate: z.object({ ids: z.array(id).min(1).max(200), moderation: z.enum(["APPROVED", "REJECTED"]) }),

  faceConsent: z.object({ accept: z.literal(true), retentionDays: z.number().int().min(1).max(90).default(30) }),
  /** Multipart form fields arrive as text. */
  faceSearchMany: z.object({ accept: z.literal("true"), retentionDays: z.coerce.number().int().min(1).max(90).default(30), eventIds: z.string().transform((s) => s.split(",")).pipe(z.array(id).min(1, "Pick at least one event").max(50)) }),
  zipQuery: z.object({ album: id.optional(), ids: z.string().transform((s) => s.split(",")).pipe(z.array(id).min(1).max(200)).optional() }),
  reel: z.object({ seconds: z.union([z.literal(20), z.literal(40), z.literal(60)]).default(40), albumId: id.nullish() }),
  matchPatch: z.object({ status: z.enum(["CONFIRMED", "REJECTED"]) }),
  search: z.object({ q: z.string().trim().min(2).max(200) }),

  collection: z.object({ name: z.string().trim().min(1).max(80) }),
  collectionItems: z.object({ add: z.array(id).max(500).default([]), remove: z.array(id).max(500).default([]) }),
  share: z.object({ mediaIds: z.array(id).min(1).max(200), title: z.string().max(120).default(""), hours: z.number().int().min(1).max(720).default(72), allowDownload: z.boolean().default(true) }),
  guestbook: z.object({ message: z.string().trim().min(1).max(500) }),
  photoRequest: z.object({ message: z.string().trim().min(3).max(500) }),
  photoRequestPatch: z.object({ status: z.enum(["DONE", "DECLINED"]) }),
  approvalSubmit: z.object({ mediaIds: z.array(id).min(1).max(200) }),
  approvalDecision: z.object({ status: z.enum(["APPROVED", "REJECTED", "CHANGES_REQUESTED"]), note: z.string().max(500).default("") }),
  approvalResubmit: z.object({ mediaId: id }),
  orgStatus: z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }),
};
export const eventPatch = S.event.omit({ organizationId: true, albums: true }).partial().extend({ password: z.string().min(4).max(64).nullish(), coverMediaId: id.optional() });

/* ---------- Response shapes used by the frontend ---------- */
export interface UserDTO { id: string; name: string; email: string; phone?: string; bio?: string; platformRole: "USER" | "SUPER_ADMIN"; emailVerified: boolean; orgs: { id: string; name: string; role: OrgRole }[] }
export interface AlbumDTO { id: string; name: string; count?: number }
export interface EventDTO {
  id: string; organizationId: string; title: string; description: string; category: EventCategory; startsAt: string; location: string;
  expiresAt: string | null; hasPassword: boolean; coverUrl: string | null; albums: AlbumDTO[]; mediaCount: number;
  settings: { guestUpload: boolean; guestDownload: boolean; requireApproval: boolean; faceSearch: boolean; guestbook: boolean };
  role: EventRole; caps: Capability[]; isClient: boolean; guestName?: string;
}
export interface MediaDTO {
  id: string; eventId: string; kind: "IMAGE" | "VIDEO"; status: "PROCESSING" | "READY" | "FAILED"; moderation: "PENDING" | "APPROVED" | "REJECTED";
  filename: string; bytes: number; width: number; height: number; duration?: number; color: string; thumbUrl: string | null; previewUrl: string | null;
  capturedAt: string; albumId: string | null; uploadedBy: string; favorite: boolean; faceCount: number; caption: string;
  quality?: { score: number; sharpness: number; blurry: boolean; duplicateOf: string | null };
  match?: { id: string; score: number; status: "CANDIDATE" | "CONFIRMED" | "REJECTED"; atSeconds?: number };
}
export interface Highlight { start: number; end: number; score: number; why: "Loud" | "Lively" }
export interface ReelDTO { id: string; status: "QUEUED" | "RENDERING" | "READY" | "FAILED"; seconds: number; failure?: string; clips?: number; photos?: number; albumId: string | null; at: string; by: string; media: MediaDTO | null }
export interface Page<T> { items: T[]; nextCursor: string | null }
export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string; details?: unknown } };
export * from "./scenes";

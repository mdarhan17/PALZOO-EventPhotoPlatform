import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose";
import { EVENT_CATEGORIES, ORG_ROLES } from "@palzoo/shared";
const { ObjectId, Mixed } = Schema.Types;
const ref = (r: string, required = true) => ({ type: ObjectId, ref: r, required });
const opts = { timestamps: true } as const;
/** Tenant key. Present on every org-owned row, and every query on those rows filters by it. */
const tenant = { organizationId: ref("Organization"), eventId: ref("Event") };

const user = new Schema({
  name: { type: String, required: true, maxlength: 80 }, email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false }, phone: String, bio: String,
  platformRole: { type: String, enum: ["USER", "SUPER_ADMIN"], default: "USER" }, emailVerifiedAt: Date, disabledAt: Date,
}, opts);

const session = new Schema({ // refresh-token rotation
  userId: ref("User"), family: { type: String, required: true, index: true }, tokenHash: { type: String, required: true, unique: true },
  usedAt: Date, expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, opts);
const otpCode = new Schema({
  email: { type: String, required: true }, purpose: { type: String, enum: ["VERIFY", "RESET"], required: true }, codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 }, expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, opts);
otpCode.index({ email: 1, purpose: 1 }, { unique: true });

/** A sign-up nobody has confirmed yet. It becomes a User only when the browser that started it enters its own code. */
const pendingSignup = new Schema({
  tokenHash: { type: String, required: true, unique: true }, email: { type: String, required: true, index: true }, name: { type: String, required: true }, passwordHash: { type: String, required: true }, organizationName: String,
  codeHash: { type: String, required: true }, codeExpiresAt: { type: Date, required: true }, attempts: { type: Number, default: 0 }, expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, opts);

const organization = new Schema({ name: { type: String, required: true }, ownerId: ref("User"), status: { type: String, enum: ["ACTIVE", "SUSPENDED"], default: "ACTIVE" }, storageBytes: { type: Number, default: 0 } }, opts);
const organizationMember = new Schema({ organizationId: ref("Organization"), userId: ref("User"), role: { type: String, enum: ORG_ROLES, required: true } }, opts);
organizationMember.index({ organizationId: 1, userId: 1 }, { unique: true }); organizationMember.index({ userId: 1 });
const subscription = new Schema({ organizationId: { ...ref("Organization"), unique: true }, plan: { type: String, enum: ["STARTER", "STUDIO", "HOUSE"], default: "STARTER" }, status: { type: String, default: "ACTIVE" }, renewsAt: Date }, opts);

const event = new Schema({
  organizationId: ref("Organization"), title: { type: String, required: true }, description: { type: String, default: "" },
  category: { type: String, enum: EVENT_CATEGORIES, required: true }, startsAt: { type: Date, required: true }, location: { type: String, default: "" },
  expiresAt: { type: Date, default: null }, passwordHash: { type: String, select: false }, hasPassword: { type: Boolean, default: false },
  coverMediaId: { type: ObjectId, ref: "MediaAsset" }, mediaCount: { type: Number, default: 0 }, createdBy: ref("User"),
  settings: {
    guestUpload: { type: Boolean, default: true }, guestDownload: { type: Boolean, default: true }, requireApproval: { type: Boolean, default: true },
    /** Off until the organiser turns it on. While off, no face template is computed for this event. */
    faceSearch: { type: Boolean, default: false }, guestbook: { type: Boolean, default: true },
  },
}, opts);
event.index({ organizationId: 1, startsAt: -1 });
const eventAlbum = new Schema({ ...tenant, name: { type: String, required: true }, order: { type: Number, default: 0 } }, opts);
eventAlbum.index({ eventId: 1, name: 1 }, { unique: true });
/** Guests and invited people. Exactly one of userId / a signed guest cookie identifies the holder. */
const eventParticipant = new Schema({
  ...tenant, userId: { type: ObjectId, ref: "User" }, name: { type: String, required: true }, invitedEmail: String, isClient: { type: Boolean, default: false },
  qrTokenId: { type: ObjectId, ref: "QRAccessToken" }, albumIds: { type: [ObjectId], default: [] }, lastSeenAt: Date,
}, opts);
eventParticipant.index({ eventId: 1, userId: 1 }, { unique: true, partialFilterExpression: { userId: { $exists: true } } });
eventParticipant.index({ userId: 1 }); eventParticipant.index({ invitedEmail: 1 });
const photographer = new Schema({ ...tenant, userId: ref("User"), assignedBy: ref("User") }, opts);
photographer.index({ eventId: 1, userId: 1 }, { unique: true }); photographer.index({ userId: 1 });

const mediaAsset = new Schema({
  ...tenant, albumId: { type: ObjectId, ref: "EventAlbum", default: null }, kind: { type: String, enum: ["IMAGE", "VIDEO"], required: true },
  filename: { type: String, required: true }, mime: { type: String, required: true }, bytes: { type: Number, required: true }, sha256: String,
  originalKey: { type: String, required: true, immutable: true }, thumbKey: String, previewKey: String,
  status: { type: String, enum: ["PROCESSING", "READY", "FAILED"], default: "PROCESSING" }, failure: String, origin: { type: String, enum: ["UPLOAD", "REEL"], default: "UPLOAD" },
  moderation: { type: String, enum: ["PENDING", "APPROVED", "REJECTED"], default: "PENDING" },
  width: Number, height: Number, duration: Number, color: { type: String, default: "#1b1230" }, caption: { type: String, default: "" }, captionSource: String,
  capturedAt: { type: Date, required: true }, uploadedBy: { subject: { type: String, required: true }, name: String, userId: ObjectId, isTeam: Boolean },
  faceCount: { type: Number, default: 0 }, qualityScore: Number, blurry: { type: Boolean, default: false }, duplicateOf: { type: ObjectId, default: null }, downloads: { type: Number, default: 0 },
}, opts);
mediaAsset.index({ eventId: 1, moderation: 1, status: 1, capturedAt: -1, _id: -1 });
mediaAsset.index({ eventId: 1, albumId: 1, capturedAt: -1, _id: -1 }); mediaAsset.index({ eventId: 1, sha256: 1 });
mediaAsset.index({ organizationId: 1, createdAt: -1 }); mediaAsset.index({ "uploadedBy.subject": 1, createdAt: -1 });
const mediaMetadata = new Schema({ ...tenant, mediaId: { ...ref("MediaAsset"), unique: true }, exif: Mixed, sharpness: Number, brightness: Number, contrast: Number, dhash: String, highlights: { type: [{ start: Number, end: Number, score: Number, why: String, _id: false }], default: undefined }, clip: { type: [Number], default: undefined, select: false } }, opts);
mediaMetadata.index({ eventId: 1 });

/**
 * MEDIA rows: anonymous templates of faces found in one event's media, only while that event has face search on.
 * SELFIE rows: one consenting person's own template. Both are encrypted and both expire.
 */
const faceEmbedding = new Schema({
  ...tenant, kind: { type: String, enum: ["MEDIA", "SELFIE"], required: true }, mediaId: { type: ObjectId, ref: "MediaAsset" }, subject: String,
  template: { type: Buffer, required: true, select: false }, model: { type: String, required: true }, box: [Number], atSeconds: Number, expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
}, opts);
faceEmbedding.index({ eventId: 1, kind: 1 }); faceEmbedding.index({ mediaId: 1 }); faceEmbedding.index({ subject: 1 });
const faceMatch = new Schema({ ...tenant, subject: { type: String, required: true }, mediaId: ref("MediaAsset"), score: Number, atSeconds: Number, status: { type: String, enum: ["CANDIDATE", "CONFIRMED", "REJECTED"], default: "CANDIDATE" }, expiresAt: { type: Date, index: { expireAfterSeconds: 0 } } }, opts);
faceMatch.index({ subject: 1, eventId: 1, mediaId: 1 }, { unique: true });
const consent = new Schema({ ...tenant, subject: { type: String, required: true }, purpose: { type: String, default: "FACE_MATCH" }, textVersion: String, retentionDays: Number, grantedAt: Date, withdrawnAt: Date }, opts);
consent.index({ subject: 1, eventId: 1 });

const uploadSession = new Schema({
  ...tenant, subject: { type: String, required: true }, filename: String, mime: String, size: Number, albumId: ObjectId, key: String, storageUploadId: String, mediaId: ref("MediaAsset"),
  status: { type: String, enum: ["OPEN", "COMPLETED", "ABORTED"], default: "OPEN" }, expiresAt: Date,
}, opts);
uploadSession.index({ subject: 1, createdAt: -1 }); uploadSession.index({ status: 1, expiresAt: 1 });
const qrAccessToken = new Schema({ ...tenant, token: { type: String, required: true, unique: true }, label: String, albumId: { type: ObjectId, default: null }, expiresAt: { type: Date, default: null }, revokedAt: Date, scans: { type: Number, default: 0 }, entries: { type: Number, default: 0 } }, opts);
qrAccessToken.index({ eventId: 1 });

const activity = new Schema({ ...tenant, type: { type: String, enum: ["SCAN", "DOWNLOAD", "UPLOAD"], required: true }, mediaId: ObjectId, subject: String, qrTokenId: ObjectId }, opts);
activity.index({ eventId: 1, type: 1, createdAt: -1 }); activity.index({ subject: 1, type: 1, createdAt: -1 }); activity.index({ organizationId: 1, type: 1 });
const favorite = new Schema({ ...tenant, subject: { type: String, required: true }, mediaId: ref("MediaAsset") }, opts);
favorite.index({ subject: 1, mediaId: 1 }, { unique: true });
const collection = new Schema({ userId: { ...ref("User"), index: true }, name: { type: String, required: true }, mediaIds: { type: [ObjectId], default: [] } }, { ...opts, suppressReservedKeysWarning: true });
const share = new Schema({ ...tenant, token: { type: String, required: true, unique: true }, subject: String, sharedBy: String, title: String, mediaIds: [ObjectId], allowDownload: Boolean, views: { type: Number, default: 0 }, revokedAt: Date, expiresAt: { type: Date, index: { expireAfterSeconds: 0 } } }, opts);
const notification = new Schema({ userId: ref("User"), type: String, title: String, body: String, link: String, readAt: Date }, opts);
notification.index({ userId: 1, createdAt: -1 });
const clientApproval = new Schema({ ...tenant, mediaId: ref("MediaAsset"), submittedBy: ref("User"), status: { type: String, enum: ["PENDING", "APPROVED", "REJECTED", "CHANGES_REQUESTED"], default: "PENDING" }, version: { type: Number, default: 1 }, history: [{ status: String, note: String, by: String, at: Date, mediaId: ObjectId, _id: false }] }, opts);
clientApproval.index({ eventId: 1, status: 1 }); clientApproval.index({ mediaId: 1 }, { unique: true });
const photoRequest = new Schema({ ...tenant, subject: String, name: String, userId: ObjectId, message: String, status: { type: String, enum: ["OPEN", "DONE", "DECLINED"], default: "OPEN" } }, opts);
photoRequest.index({ eventId: 1, createdAt: -1 });
const guestbookEntry = new Schema({ ...tenant, subject: String, name: String, message: String }, opts);
guestbookEntry.index({ eventId: 1, createdAt: -1 });
const reel = new Schema({ ...tenant, albumId: { type: ObjectId, default: null }, seconds: { type: Number, required: true }, status: { type: String, enum: ["QUEUED", "RENDERING", "READY", "FAILED"], default: "QUEUED" }, failure: String, mediaId: ObjectId, clips: Number, photos: Number, createdBy: ref("User"), createdByName: String }, opts);
reel.index({ eventId: 1, createdAt: -1 });
const auditLog = new Schema({ organizationId: ObjectId, eventId: ObjectId, actor: String, actorName: String, action: { type: String, required: true }, target: String, meta: Mixed, ip: String }, { timestamps: { createdAt: true, updatedAt: false } });
auditLog.index({ organizationId: 1, createdAt: -1 }); auditLog.index({ createdAt: -1 });

const m = <T extends Schema>(name: string, s: T) => mongoose.model(name, s) as unknown as mongoose.Model<InferSchemaType<T>>;
export const User = m("User", user), Session = m("Session", session), OtpCode = m("OtpCode", otpCode), PendingSignup = m("PendingSignup", pendingSignup), Reel = m("Reel", reel), Organization = m("Organization", organization),
  OrganizationMember = m("OrganizationMember", organizationMember), Subscription = m("Subscription", subscription), Event = m("Event", event),
  EventAlbum = m("EventAlbum", eventAlbum), EventParticipant = m("EventParticipant", eventParticipant), Photographer = m("Photographer", photographer),
  MediaAsset = m("MediaAsset", mediaAsset), MediaMetadata = m("MediaMetadata", mediaMetadata), FaceEmbedding = m("FaceEmbedding", faceEmbedding),
  FaceMatch = m("FaceMatch", faceMatch), Consent = m("Consent", consent), UploadSession = m("UploadSession", uploadSession), QRAccessToken = m("QRAccessToken", qrAccessToken),
  Activity = m("Activity", activity), Favorite = m("Favorite", favorite), Collection = m("Collection", collection), Share = m("Share", share),
  Notification = m("Notification", notification), ClientApproval = m("ClientApproval", clientApproval), PhotoRequest = m("PhotoRequest", photoRequest),
  GuestbookEntry = m("GuestbookEntry", guestbookEntry), AuditLog = m("AuditLog", auditLog);
export type UserDoc = HydratedDocument<InferSchemaType<typeof user>>;
export type EventDoc = HydratedDocument<InferSchemaType<typeof event>>;
export type MediaDoc = HydratedDocument<InferSchemaType<typeof mediaAsset>>;
export type ParticipantDoc = HydratedDocument<InferSchemaType<typeof eventParticipant>>;

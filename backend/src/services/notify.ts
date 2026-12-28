import type { Request } from "express";
import type { Types } from "mongoose";
import { AuditLog, Notification } from "../models";
import { emitTo } from "../lib/realtime";
export async function notify(userId: Types.ObjectId | string, n: { type: string; title: string; body?: string; link?: string }) {
  const d = await Notification.create({ userId, ...n });
  emitTo(`user:${userId}`, "notification", { id: d.id, ...n });
}
export async function audit(req: Request, action: string, o: { organizationId?: any; eventId?: any; target?: string; meta?: unknown; actor?: string; actorName?: string } = {}) {
  const u = req.principal?.user;
  await AuditLog.create({ action, actor: u ? `u:${u.id}` : o.actor, actorName: u?.name ?? o.actorName, ip: req.ip, organizationId: o.organizationId, eventId: o.eventId, target: o.target, meta: o.meta });
}

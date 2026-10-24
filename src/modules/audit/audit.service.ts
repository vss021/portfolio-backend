import { Request } from "express";
import { Types } from "mongoose";
import { logger } from "../../utils/logger";
import { ActorType, AuditEvent } from "./audit.model";

export interface AuditEntry {
  action: string;
  actorType?: ActorType;
  actorUserId?: string | undefined;
  tenantId?: string | undefined;
  targetType?: string;
  targetId?: string | undefined;
  requestId?: string | undefined;
  outcome?: "success" | "failure";
  reason?: string | undefined;
  /** Caller-allowlisted, non-sensitive fields only. Never tokens, passwords or message bodies. */
  metadata?: Record<string, string | number | boolean | null>;
}

const oid = (v?: string) => (v && Types.ObjectId.isValid(v) ? new Types.ObjectId(v) : undefined);

export const auditService = {
  /**
   * Records an audit event. An audit-write failure is logged loudly but does
   * not fail the business operation that already committed.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await AuditEvent.create({
        action: entry.action,
        actorType: entry.actorType ?? (entry.actorUserId ? "user" : "system"),
        actorUserId: oid(entry.actorUserId),
        tenantId: oid(entry.tenantId),
        targetType: entry.targetType,
        targetId: entry.targetId,
        requestId: entry.requestId,
        outcome: entry.outcome ?? "success",
        reason: entry.reason,
        metadata: entry.metadata,
      });
    } catch (err) {
      logger.error("Failed to write audit event", { err, action: entry.action, requestId: entry.requestId });
    }
  },

  /** Convenience: fills actor, tenant and request id from the request. */
  fromRequest(req: Request, entry: Omit<AuditEntry, "actorUserId" | "requestId">): Promise<void> {
    return this.record({
      ...entry,
      actorUserId: req.user?.id,
      tenantId: entry.tenantId ?? req.tenantContext?.tenantId,
      requestId: req.id,
    });
  },
};

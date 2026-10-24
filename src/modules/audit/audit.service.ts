import { Types } from "mongoose";

import { type DomainEvent, eventBus } from "@/shared/events";

import { AuditEvent } from "./audit.model";

const toObjectId = (v?: string) => (v && Types.ObjectId.isValid(v) ? new Types.ObjectId(v) : undefined);

export const auditService = {
  /** Persists one domain event as an append-only audit record. */
  async record(event: DomainEvent): Promise<void> {
    await AuditEvent.create({
      action: event.type,
      actorType: event.actorType ?? (event.actor?.userId ? "user" : "system"),
      actorUserId: toObjectId(event.actor?.userId),
      tenantId: toObjectId(event.tenantId),
      targetType: event.target?.type,
      targetId: event.target?.id,
      requestId: event.actor?.requestId,
      outcome: event.outcome ?? "success",
      reason: event.reason,
      metadata: event.metadata,
    });
  },
};

let unsubscribe: (() => void) | undefined;

/**
 * Every domain event is audited. Called once at composition time
 * (app factory, CLI runner); idempotent.
 */
export const registerAuditSubscriber = (): void => {
  unsubscribe ??= eventBus.subscribe((event) => auditService.record(event));
};

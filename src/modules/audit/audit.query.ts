import { type FilterQuery, type PipelineStage, Types } from "mongoose";

import { type PaginationMeta } from "@/shared/http/respond";

import { AuditEvent, type IAuditEvent } from "./audit.model";
import { type ListPlatformAuditQuery, type ListTenantAuditQuery } from "./audit.schemas";

/**
 * Collections joined for display. Read by name in a `$lookup` (one query per
 * page, no N+1) so the audit module stays independent of the users and
 * tenants modules. Mongoose's default names for the `User` / `Tenant` models.
 */
const USERS_COLLECTION = "users";
const TENANTS_COLLECTION = "tenants";

/**
 * Actions a Client Admin never sees in their activity log even when they
 * carry their tenantId: sales pipeline and platform-operator events.
 */
const PLATFORM_ONLY_ACTIONS = /^(lead|user|platform|cli)\./;

/** Metadata keys stripped from the tenant-facing log (operational detail). */
const INTERNAL_METADATA_KEYS = new Set(["ip", "userAgent", "requestId"]);

export interface AuditItem {
  id: string;
  action: string;
  actorType: IAuditEvent["actorType"];
  actor: { id: string; name: string; email: string } | null;
  targetType?: string;
  targetId?: string;
  tenant?: { id: string; name: string; slug: string } | null;
  outcome: IAuditEvent["outcome"];
  reason?: string;
  metadata?: Record<string, unknown>;
  requestId?: string;
  createdAt: Date;
}

type Joined = IAuditEvent & {
  _id: Types.ObjectId;
  actorDoc?: { _id: Types.ObjectId; fullName: string; email: string }[];
  tenantDoc?: { _id: Types.ObjectId; name: string; slug: string }[];
};

const actionMatch = (action?: string) => {
  if (!action) return {};
  if (!action.endsWith(".")) return { action };
  const escaped = action.replace(/\./g, "\\.");
  return { action: { $regex: `^${escaped}` } };
};

const dateRange = (from?: Date, to?: Date) =>
  from || to ? { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {};

const lookup = (from: string, localField: string, as: string, project: Record<string, 1>): PipelineStage => ({
  $lookup: {
    from,
    let: { id: `$${localField}` },
    pipeline: [{ $match: { $expr: { $eq: ["$_id", "$$id"] } } }, { $project: project }],
    as,
  },
});

/** One page: matching events newest first, with actor (and tenant) resolved in the same query. */
const findPage = async (
  filter: FilterQuery<IAuditEvent>,
  { page, limit }: { page: number; limit: number },
  joinTenant: boolean,
): Promise<{ rows: Joined[]; meta: PaginationMeta }> => {
  const pipeline: PipelineStage[] = [
    { $match: filter },
    { $sort: { createdAt: -1, _id: -1 } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    lookup(USERS_COLLECTION, "actorUserId", "actorDoc", { fullName: 1, email: 1 }),
    ...(joinTenant ? [lookup(TENANTS_COLLECTION, "tenantId", "tenantDoc", { name: 1, slug: 1 })] : []),
  ];
  const [rows, total] = await Promise.all([
    AuditEvent.aggregate<Joined>(pipeline).exec(),
    AuditEvent.countDocuments(filter).exec(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    rows,
    meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
  };
};

const toItem = (row: Joined): AuditItem => {
  const actor = row.actorDoc?.[0];
  return {
    id: String(row._id),
    action: row.action,
    actorType: row.actorType,
    actor: actor ? { id: String(actor._id), name: actor.fullName, email: actor.email } : null,
    ...(row.targetType && { targetType: row.targetType }),
    ...(row.targetId && { targetId: row.targetId }),
    outcome: row.outcome,
    ...(row.reason && { reason: row.reason }),
    ...(row.metadata && { metadata: row.metadata }),
    createdAt: row.createdAt,
  };
};

export const auditQuery = {
  /** Super Admin: every event, filterable by tenant, actor, action, outcome and date. */
  async listPlatform(q: ListPlatformAuditQuery) {
    const filter: FilterQuery<IAuditEvent> = {
      ...actionMatch(q.action),
      ...(q.tenantId && { tenantId: new Types.ObjectId(q.tenantId) }),
      ...(q.actorUserId && { actorUserId: new Types.ObjectId(q.actorUserId) }),
      ...(q.outcome && { outcome: q.outcome }),
      ...dateRange(q.from, q.to),
    };
    const { rows, meta } = await findPage(filter, q, true);
    const items = rows.map((row) => {
      const tenant = row.tenantDoc?.[0];
      return {
        ...toItem(row),
        tenant: tenant ? { id: String(tenant._id), name: tenant.name, slug: tenant.slug } : null,
        ...(row.requestId && { requestId: row.requestId }),
      };
    });
    return { items, meta };
  },

  /**
   * Client Admin: their own workspace's events only. The tenant comes from
   * the session (never the query); platform-only actions are excluded and
   * internal metadata is stripped.
   */
  async listTenant(tenantId: string, q: ListTenantAuditQuery) {
    const requested = actionMatch(q.action).action;
    const filter: FilterQuery<IAuditEvent> = {
      tenantId: new Types.ObjectId(tenantId),
      ...dateRange(q.from, q.to),
      // $and keeps the exclusion even when an action filter is given.
      $and: [
        { action: { $not: PLATFORM_ONLY_ACTIONS } },
        ...(requested !== undefined ? [{ action: requested }] : []),
      ],
    };
    const { rows, meta } = await findPage(filter, q, false);
    const items = rows.map((row) => {
      const item = toItem(row);
      if (!item.metadata) return item;
      const metadata = Object.fromEntries(
        Object.entries(item.metadata).filter(([k]) => !INTERNAL_METADATA_KEYS.has(k)),
      );
      return { ...item, metadata };
    });
    return { items, meta };
  },
};

import { type FilterQuery } from "mongoose";

import { BaseRepository } from "@/shared/database";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { type ListQuery, searchFilter, toSort } from "@/shared/validation";

import { tenantKeyService } from "./keys/tenant-key.service";
import { type ITenant, Tenant } from "./tenant.model";
import { canTransitionTenant, TENANT_STATUS, TENANT_STATUS_VALUES, type TenantStatus } from "./tenant.policy";

const repo = new BaseRepository<ITenant>(Tenant);

const ADMIN_FIELDS =
  "name slug status publicAccessEnabled onboardingStatus primaryAdminUserId approvedLeadId activatedAt suspendedAt suspensionReason createdAt updatedAt";

/** Platform-level (Super Admin) tenant operations: metadata only, never tenant content. */
export const tenantAdminService = {
  list({ page, limit, sort, q }: ListQuery, status?: TenantStatus) {
    const filter: FilterQuery<ITenant> = { ...(status && { status }), ...searchFilter(q, ["name", "slug"]) };
    return repo.findPage({ filter, page, limit, sort: toSort(sort), select: ADMIN_FIELDS });
  },

  async get(id: string) {
    const tenant = await repo.findById(id, ADMIN_FIELDS);
    if (!tenant) throw ApiError.notFound("Tenant");
    return { ...tenant, keys: await tenantKeyService.listMetadata(id) };
  },

  /** Rotates a tenant's publishable key; 404 for unknown tenants (no orphan keys). */
  async rotateKey(id: string, opts: { actor: Actor; reason: string }) {
    if (!(await Tenant.exists({ _id: id }).exec())) throw ApiError.notFound("Tenant");
    return tenantKeyService.rotate(id, opts);
  },

  async countByStatus(): Promise<Record<TenantStatus, number>> {
    const rows = await Tenant.aggregate<{ _id: TenantStatus; count: number }>([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]).exec();
    const counts = Object.fromEntries(TENANT_STATUS_VALUES.map((s) => [s, 0])) as Record<
      TenantStatus,
      number
    >;
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  },

  /** Lifecycle change with the policy's allowed transitions; reason required when restricting. */
  async changeStatus(
    id: string,
    input: { status: TenantStatus; reason?: string | undefined; publicAccessEnabled?: boolean | undefined },
    actor: Actor,
  ) {
    const tenant = await Tenant.findById(id).exec();
    if (!tenant) throw ApiError.notFound("Tenant");

    const from = tenant.status;
    if (input.status !== from && !canTransitionTenant(from, input.status)) {
      throw ApiError.conflict(`Cannot change a tenant from "${from}" to "${input.status}".`);
    }
    // Restricting or irreversible changes must say why (it goes to the audit log).
    const needsReason = (
      [TENANT_STATUS.SUSPENDED, TENANT_STATUS.OFFBOARDING, TENANT_STATUS.ARCHIVED] as TenantStatus[]
    ).includes(input.status);
    if (needsReason && input.status !== from && (input.reason?.length ?? 0) < 3) {
      throw ApiError.validation("A reason is required to suspend, offboard or archive a tenant.", [
        { field: "body.reason", message: "Give a reason (at least 3 characters)." },
      ]);
    }

    const now = new Date();
    tenant.status = input.status;
    if (input.publicAccessEnabled !== undefined) tenant.publicAccessEnabled = input.publicAccessEnabled;
    if (input.status === TENANT_STATUS.ACTIVE) {
      tenant.activatedAt ??= now;
      tenant.onboardingStatus = "completed";
      tenant.suspendedAt = undefined;
      tenant.suspensionReason = undefined;
    }
    if (input.status === TENANT_STATUS.SUSPENDED) {
      tenant.suspendedAt = now;
      tenant.suspensionReason = input.reason;
    }
    if (input.status === TENANT_STATUS.OFFBOARDING || input.status === TENANT_STATUS.ARCHIVED) {
      tenant.offboardedAt ??= now;
    }
    await tenant.save();

    if (input.status === TENANT_STATUS.ARCHIVED) {
      await tenantKeyService.revokeAll(id, { actor, reason: "tenant archived" });
    }
    await eventBus.publish({
      type: "tenant.status_changed",
      actor,
      tenantId: id,
      target: { type: "Tenant", id },
      reason: input.reason,
      metadata: { from, to: input.status },
    });
    return tenantAdminService.get(id);
  },
};

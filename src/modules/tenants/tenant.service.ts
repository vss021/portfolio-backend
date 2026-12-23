import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";

import { type ITenant, Tenant } from "./tenant.model";
import { TENANT_ACCESS_POLICY, type TenantAccess, type TenantStatus } from "./tenant.policy";

export interface TenantAccessState {
  status: TenantStatus;
  access: TenantAccess;
  /** Status allows public reads AND the platform switch is on. */
  publiclyVisible: boolean;
}

const SUMMARY_FIELDS = "name slug status publicAccessEnabled onboardingStatus activatedAt settings createdAt";

export const tenantService = {
  /** Status-derived permissions, read on every tenant-scoped request. */
  async getAccessState(tenantId: string): Promise<TenantAccessState | null> {
    const tenant = await Tenant.findById(tenantId).select("status publicAccessEnabled").lean().exec();
    if (!tenant) return null;
    const access = TENANT_ACCESS_POLICY[tenant.status];
    return {
      status: tenant.status,
      access,
      publiclyVisible: access.publicRead && tenant.publicAccessEnabled !== false,
    };
  },

  async getSummary(tenantId: string) {
    const tenant = await Tenant.findById(tenantId).select(SUMMARY_FIELDS).lean().exec();
    if (!tenant) throw ApiError.notFound("Tenant");
    return tenant;
  },

  /** Client Admin: their own workspace settings (audited). */
  async updateSettings(tenantId: string, input: { contactFormEnabled: boolean }, actor: Actor) {
    const res = await Tenant.updateOne(
      { _id: tenantId },
      { $set: { "settings.contactFormEnabled": input.contactFormEnabled } },
      { runValidators: true },
    ).exec();
    if (!res.matchedCount) throw ApiError.notFound("Tenant");
    await eventBus.publish({
      type: "tenant.settings_updated",
      actor,
      tenantId,
      target: { type: "Tenant", id: tenantId },
      metadata: { contactFormEnabled: input.contactFormEnabled },
    });
    return tenantService.getSummary(tenantId);
  },

  async isContactFormEnabled(tenantId: string): Promise<boolean> {
    const tenant = await Tenant.findById(tenantId).select("settings.contactFormEnabled").lean().exec();
    // A missing flag (older documents) means enabled, matching the schema default.
    return !!tenant && tenant.settings?.contactFormEnabled !== false;
  },

  async findIdBySlug(slug: string): Promise<{ id: string; name: string } | null> {
    const tenant = await Tenant.findOne({ slug }).select("name").lean().exec();
    return tenant ? { id: String(tenant._id), name: tenant.name } : null;
  },

  async create(data: Pick<ITenant, "name" | "slug"> & Partial<ITenant>) {
    const tenant = await Tenant.create(data);
    return { id: String(tenant._id), name: tenant.name, slug: tenant.slug };
  },

  async isSlugTaken(slug: string): Promise<boolean> {
    return (await Tenant.exists({ slug }).exec()) !== null;
  },

  async setPrimaryAdmin(tenantId: string, userId: string): Promise<void> {
    await Tenant.updateOne({ _id: tenantId }, { $set: { primaryAdminUserId: userId } }).exec();
  },

  /** Compensation for a failed provisioning only; tenants are otherwise never hard-deleted. */
  async removeUnprovisioned(tenantId: string): Promise<void> {
    await Tenant.deleteOne({ _id: tenantId }).exec();
  },
};

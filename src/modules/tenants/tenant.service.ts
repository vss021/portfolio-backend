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

  async isContactFormEnabled(tenantId: string): Promise<boolean> {
    const tenant = await Tenant.findById(tenantId).select("settings.contactFormEnabled").lean().exec();
    return tenant?.settings.contactFormEnabled === true;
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

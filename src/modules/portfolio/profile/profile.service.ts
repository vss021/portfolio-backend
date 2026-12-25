import { tenantService } from "@/modules/tenants";
import { TenantRepository } from "@/shared/database";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { type IncomingFile, type MediaFile, mediaStorage } from "@/shared/infra/media-storage";
import { type TenantContext } from "@/shared/tenancy";

import { type IPortfolioProfile, PortfolioProfile } from "./profile.model";
import { type UpdateProfileInput } from "./profile.schemas";

const repo = new TenantRepository<IPortfolioProfile>(PortfolioProfile);

const PUBLIC_FIELDS =
  "fullName headline titles aboutMe services avatar.url resume.url portfolioURL githubURL instagramURL twitterURL linkedInURL facebookURL seo showContactDetails contactEmail phone";
const DASHBOARD_FIELDS = "-__v -tenantId";

export interface ProfileFiles {
  avatar?: IncomingFile | undefined;
  resume?: IncomingFile | undefined;
}

const uploadProfileFiles = (ctx: TenantContext, files: ProfileFiles) =>
  Promise.all([
    files.avatar ? mediaStorage.upload(files.avatar, { tenantId: ctx.tenantId, kind: "avatar" }) : undefined,
    files.resume
      ? mediaStorage.upload(
          files.resume,
          { tenantId: ctx.tenantId, kind: "resume" },
          { resource_type: "auto" },
        )
      : undefined,
  ]);

const discard = (ctx: TenantContext, ...media: (MediaFile | undefined)[]) =>
  Promise.all(media.map((m) => mediaStorage.remove(m?.public_id, ctx.tenantId)));

export const profileService = {
  /** Initial profile for a newly provisioned tenant. */
  async create(ctx: TenantContext, data: { fullName: string; contactEmail?: string }) {
    return repo.create(ctx, { ...data, showContactDetails: false, seo: {} });
  },

  /** Compensation for a failed provisioning only. */
  async removeForTenant(ctx: TenantContext): Promise<void> {
    const profile = await repo.findOne(ctx, {}, "_id");
    if (profile) await repo.deleteById(ctx, String(profile._id));
  },

  async get(ctx: TenantContext) {
    const profile = await repo.findOne(ctx, {}, DASHBOARD_FIELDS);
    if (!profile) throw ApiError.notFound("Portfolio profile");
    return profile;
  },

  /**
   * Allowlisted public view; contact details only if the owner opted in.
   * `contactFormEnabled` tells the site whether to show its contact form.
   */
  async getPublic(ctx: TenantContext) {
    const [profile, contactFormEnabled] = await Promise.all([
      repo.findOne(ctx, {}, PUBLIC_FIELDS),
      tenantService.isContactFormEnabled(ctx.tenantId),
    ]);
    if (!profile) throw ApiError.notFound("Portfolio profile");
    const { showContactDetails, contactEmail, phone, ...publicFields } = profile;
    return {
      ...publicFields,
      ...(showContactDetails && { contactEmail, phone }),
      contactFormEnabled,
    };
  },

  async update(ctx: TenantContext, input: UpdateProfileInput, files: ProfileFiles, actor: Actor) {
    const existing = await repo.findOne(ctx, {}, "avatar resume");
    if (!existing) throw ApiError.notFound("Portfolio profile");

    const [avatar, resume] = await uploadProfileFiles(ctx, files);
    const { seoTitle, seoDescription, ...fields } = input;
    try {
      await repo.updateById(ctx, String(existing._id), {
        $set: {
          ...fields,
          ...(seoTitle !== undefined && { "seo.title": seoTitle }),
          ...(seoDescription !== undefined && { "seo.description": seoDescription }),
          ...(avatar && { avatar }),
          ...(resume && { resume }),
        },
      });
    } catch (err) {
      await discard(ctx, avatar, resume);
      throw err;
    }
    // Old files go only after the DB points at the new ones.
    await discard(ctx, avatar && existing.avatar, resume && existing.resume);

    await eventBus.publish({
      type: "portfolio_profile.updated",
      actor,
      tenantId: ctx.tenantId,
      target: { type: "PortfolioProfile", id: String(existing._id) },
      metadata: { avatarChanged: Boolean(avatar), resumeChanged: Boolean(resume) },
    });
    return profileService.get(ctx);
  },
};

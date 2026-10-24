import type { UploadedFile } from "express-fileupload";
import { Actor } from "../../core/contentService";
import { IMediaFile } from "../../core/schemaPlugins";
import { TenantContext } from "../../core/tenancy";
import { TenantRepository } from "../../core/TenantRepository";
import { mediaService } from "../../services/media.service";
import { ApiError } from "../../utils/ApiError";
import { auditService } from "../audit/audit.service";
import { IPortfolioProfile, PortfolioProfile } from "./portfolioProfile.model";
import { UpdateProfileInput } from "./portfolioProfile.validation";

const repo = new TenantRepository<IPortfolioProfile>(PortfolioProfile);

const PUBLIC_FIELDS =
  "fullName headline aboutMe avatar.url resume.url portfolioURL githubURL instagramURL twitterURL linkedInURL facebookURL seo showContactDetails contactEmail phone";
const DASHBOARD_FIELDS = "-__v -tenantId";

export interface ProfileFiles {
  avatar?: UploadedFile | undefined;
  resume?: UploadedFile | undefined;
}

export const portfolioProfileService = {
  async get(ctx: TenantContext) {
    const profile = await repo.findOne(ctx, {}, DASHBOARD_FIELDS);
    if (!profile) throw ApiError.notFound("Portfolio profile");
    return profile;
  },

  /** Allowlisted public view; contact details only if the owner opted in. */
  async getPublic(ctx: TenantContext) {
    const profile = await repo.findOne(ctx, {}, PUBLIC_FIELDS);
    if (!profile) throw ApiError.notFound("Portfolio profile");
    const { showContactDetails, contactEmail, phone, ...rest } = profile;
    return showContactDetails ? { ...rest, contactEmail, phone } : rest;
  },

  async update(ctx: TenantContext, input: UpdateProfileInput, files: ProfileFiles, actor: Actor) {
    const existing = await repo.findOne(ctx, {}, "avatar resume");
    if (!existing) throw ApiError.notFound("Portfolio profile");

    const [avatar, resume] = await Promise.all([
      files.avatar ? mediaService.upload(files.avatar, { tenantId: ctx.tenantId, kind: "avatar" }) : undefined,
      files.resume
        ? mediaService.upload(files.resume, { tenantId: ctx.tenantId, kind: "resume" }, { resource_type: "auto" })
        : undefined,
    ]);
    const discard = (...m: (IMediaFile | undefined)[]) =>
      Promise.all(m.map((x) => mediaService.remove(x?.public_id, ctx.tenantId)));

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
      await discard(avatar, resume);
      throw err;
    }
    // Old files only after the DB points at the new ones.
    await discard(avatar && existing.avatar, resume && existing.resume);

    await auditService.record({
      action: "portfolio_profile.updated",
      actorUserId: actor.userId,
      requestId: actor.requestId,
      tenantId: ctx.tenantId,
      targetType: "PortfolioProfile",
      targetId: String(existing._id),
      metadata: { avatarChanged: !!avatar, resumeChanged: !!resume },
    });
    return this.get(ctx);
  },
};

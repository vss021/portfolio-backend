import type { UploadedFile } from "express-fileupload";
import { Model } from "mongoose";
import type { FilterQuery } from "mongoose";
import { CONTENT_STATUS } from "../constants/lifecycle";
import { auditService } from "../modules/audit/audit.service";
import { MediaKind, mediaService } from "../services/media.service";
import { ApiError } from "../utils/ApiError";
import { IContentPublishing, IMediaFile } from "./schemaPlugins";
import { TenantContext } from "./tenancy";
import { TenantRepository } from "./TenantRepository";
import { ListQuery, buildSearchFilter, toSort } from "./validation";

export interface Actor {
  userId?: string | undefined;
  requestId?: string | undefined;
}

export interface Visibility {
  /** true for public callers: drafts are invisible and output is allowlisted. */
  publicOnly: boolean;
}

interface ContentServiceConfig {
  label: string;
  searchFields: readonly string[];
  /** Allowlisted fields returned to public callers (PRD FR-033). */
  publicSelect: string;
  media?: { field: string; kind: MediaKind };
  /** Maps validated input to stored fields (e.g. slug generation, nested paths). */
  prepareCreate?: (ctx: TenantContext, input: Input) => Promise<Input> | Input;
  prepareUpdate?: (ctx: TenantContext, input: Input, id: string) => Promise<Input> | Input;
}

const DASHBOARD_SELECT = "-__v -tenantId";
const PUBLISHED = { status: CONTENT_STATUS.PUBLISHED };

export type Input = Record<string, unknown> & { status?: string | undefined };

/**
 * Tenant-scoped CRUD shared by every portfolio content type (projects,
 * skills, timelines, software applications). Encapsulates the rules that
 * must never drift between modules: tenant scope, draft visibility, media
 * upload/rollback/cleanup, `publishedAt` bookkeeping and publish auditing.
 */
export const createContentService = <T extends IContentPublishing>(model: Model<T>, cfg: ContentServiceConfig) => {
  const repo = new TenantRepository<T>(model);
  const select = (v: Visibility) => (v.publicOnly ? cfg.publicSelect : DASHBOARD_SELECT);
  const visible = (v: Visibility) => (v.publicOnly ? PUBLISHED : {});

  const auditPublishChange = async (ctx: TenantContext, actor: Actor, id: string, status: string) =>
    auditService.record({
      action: status === CONTENT_STATUS.PUBLISHED ? "content.published" : "content.unpublished",
      actorUserId: actor.userId,
      requestId: actor.requestId,
      tenantId: ctx.tenantId,
      targetType: cfg.label,
      targetId: id,
    });

  const withPublishedAt = (input: Input, previousStatus?: string) =>
    input.status === CONTENT_STATUS.PUBLISHED && previousStatus !== CONTENT_STATUS.PUBLISHED
      ? { ...input, publishedAt: new Date() }
      : input;

  return {
    repo,

    list(ctx: TenantContext, { page, limit, sort, q }: ListQuery, v: Visibility, extraFilter: FilterQuery<T> = {}) {
      return repo.findPaginated(ctx, {
        filter: { ...extraFilter, ...visible(v), ...buildSearchFilter(q, cfg.searchFields) } as FilterQuery<T>,
        page,
        limit,
        sort: toSort(sort),
        select: select(v),
      });
    },

    async findOne(ctx: TenantContext, filter: FilterQuery<T>, v: Visibility) {
      const item = await repo.findOne(ctx, { ...filter, ...visible(v) } as FilterQuery<T>, select(v));
      if (!item) throw ApiError.notFound(cfg.label);
      return item;
    },

    getById(ctx: TenantContext, id: string, v: Visibility) {
      return this.findOne(ctx, { _id: id } as FilterQuery<T>, v);
    },

    async create(ctx: TenantContext, input: Input, actor: Actor, file?: UploadedFile) {
      const data = withPublishedAt(cfg.prepareCreate ? await cfg.prepareCreate(ctx, input) : input);
      const created = cfg.media
        ? await mediaService.withUpload(
            ctx.tenantId,
            () => mediaService.upload(file!, { tenantId: ctx.tenantId, kind: cfg.media!.kind }),
            (media) => repo.create(ctx, { ...data, [cfg.media!.field]: media } as Partial<T>)
          )
        : await repo.create(ctx, data as Partial<T>);

      if (input.status === CONTENT_STATUS.PUBLISHED) {
        await auditPublishChange(ctx, actor, String(created._id), CONTENT_STATUS.PUBLISHED);
      }
      return this.getById(ctx, String(created._id), { publicOnly: false });
    },

    async update(ctx: TenantContext, id: string, input: Input, actor: Actor, file?: UploadedFile) {
      const mediaField = cfg.media?.field;
      const existing = await repo.findById(ctx, id, ["status", mediaField].filter(Boolean).join(" "));
      if (!existing) throw ApiError.notFound(cfg.label);

      const previousStatus = existing.status;
      const prepared = cfg.prepareUpdate ? await cfg.prepareUpdate(ctx, input, id) : input;
      const data = withPublishedAt(prepared, previousStatus);

      if (cfg.media && file) {
        await mediaService.withUpload(
          ctx.tenantId,
          () => mediaService.upload(file, { tenantId: ctx.tenantId, kind: cfg.media!.kind }),
          (media) => repo.updateById(ctx, id, { $set: { ...data, [mediaField!]: media } })
        );
        const old = (existing as unknown as Record<string, IMediaFile | undefined>)[mediaField!];
        await mediaService.remove(old?.public_id, ctx.tenantId);
      } else {
        await repo.updateById(ctx, id, { $set: data });
      }

      if (input.status && input.status !== previousStatus) {
        await auditPublishChange(ctx, actor, id, input.status);
      }
      return this.getById(ctx, id, { publicOnly: false });
    },

    async remove(ctx: TenantContext, id: string, actor: Actor): Promise<void> {
      const deleted = await repo.deleteById(ctx, id);
      if (!deleted) throw ApiError.notFound(cfg.label);
      if (cfg.media) {
        const media = (deleted as unknown as Record<string, IMediaFile | undefined>)[cfg.media.field];
        await mediaService.remove(media?.public_id, ctx.tenantId);
      }
      await auditService.record({
        action: "content.deleted",
        actorUserId: actor.userId,
        requestId: actor.requestId,
        tenantId: ctx.tenantId,
        targetType: cfg.label,
        targetId: id,
      });
    },
  };
};

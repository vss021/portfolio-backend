import { type FilterQuery, type Model } from "mongoose";

import { CONTENT_STATUS, type ContentPublishing, TenantRepository } from "@/shared/database";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import {
  type IncomingFile,
  type MediaFile,
  type MediaKind,
  mediaStorage,
} from "@/shared/infra/media-storage";
import { type TenantContext } from "@/shared/tenancy";
import { type ListQuery, searchFilter, toSort } from "@/shared/validation";

/** Validated write payload (after Zod). */
export type ContentInput = Record<string, unknown> & { status?: string | undefined };

export interface Visibility {
  /** Public callers: drafts are invisible and output is allowlisted. */
  publicOnly: boolean;
}

export interface ContentServiceConfig {
  /** Human label used in messages and audit targets, e.g. "Project". */
  label: string;
  searchFields: readonly string[];
  /** Allowlisted projection for public callers. */
  publicSelect: string;
  /** Optional single media field managed by the service. */
  media?: { field: string; kind: MediaKind };
  /** Other stored assets (e.g. a gallery) deleted together with the document. */
  extraMediaIds?: (doc: unknown) => (string | undefined)[];
  /** Map validated input to stored fields (slug generation, nested paths, …). */
  prepareCreate?: (ctx: TenantContext, input: ContentInput) => Promise<ContentInput> | ContentInput;
  prepareUpdate?: (
    ctx: TenantContext,
    input: ContentInput,
    id: string,
  ) => Promise<ContentInput> | ContentInput;
}

const DASHBOARD_SELECT = "-__v -tenantId";
const PUBLISHED_ONLY = { status: CONTENT_STATUS.PUBLISHED };

/**
 * Tenant-scoped CRUD shared by every portfolio content type. It owns the
 * rules that must never drift between resources:
 *
 *  - every query goes through TenantRepository (tenant scope)
 *  - drafts are invisible to public callers; public output is allowlisted
 *  - media: upload → persist → delete old (rollback on failure)
 *  - `publishedAt` bookkeeping and publish/unpublish/delete events
 */
export const createContentService = <T extends ContentPublishing>(
  model: Model<T>,
  cfg: ContentServiceConfig,
) => {
  const repo = new TenantRepository<T>(model);
  const select = (v: Visibility) => (v.publicOnly ? cfg.publicSelect : DASHBOARD_SELECT);
  const visibleTo = (v: Visibility) => (v.publicOnly ? PUBLISHED_ONLY : {});

  // Audit metadata names the resource only: never the payload.
  const emit = (
    type: string,
    ctx: TenantContext,
    actor: Actor,
    id?: string,
    extra: { count?: number } = {},
  ) =>
    eventBus.publish({
      type,
      actor,
      tenantId: ctx.tenantId,
      target: { type: cfg.label, id },
      metadata: { resource: cfg.label, ...extra },
    });

  /** Public lists default to manual order; newest first among equal positions. */
  const sortOf = (sort: string): Record<string, 1 | -1> => {
    const order = toSort(sort);
    return "sortOrder" in order ? { ...order, createdAt: -1 } : order;
  };

  const withPublishedAt = (input: ContentInput, previous?: string): ContentInput =>
    input.status === CONTENT_STATUS.PUBLISHED && previous !== CONTENT_STATUS.PUBLISHED
      ? { ...input, publishedAt: new Date() }
      : input;

  const mediaOf = (doc: unknown): MediaFile | undefined =>
    cfg.media ? (doc as Record<string, MediaFile | undefined>)[cfg.media.field] : undefined;

  const upload = (ctx: TenantContext, file: IncomingFile) => () =>
    mediaStorage.upload(file, { tenantId: ctx.tenantId, kind: cfg.media!.kind });

  const service = {
    /** Exposed for resource-specific helpers (e.g. slug uniqueness). */
    repo,

    list(ctx: TenantContext, { page, limit, sort, q }: ListQuery, v: Visibility) {
      return repo.findPage(ctx, {
        filter: { ...visibleTo(v), ...searchFilter(q, cfg.searchFields) },
        page,
        limit,
        sort: sortOf(sort),
        select: select(v),
      });
    },

    async findOne(ctx: TenantContext, filter: FilterQuery<T>, v: Visibility) {
      const item = await repo.findOne(ctx, { ...filter, ...visibleTo(v) }, select(v));
      if (!item) throw ApiError.notFound(cfg.label);
      return item;
    },

    getById(ctx: TenantContext, id: string, v: Visibility) {
      return service.findOne(ctx, { _id: id }, v);
    },

    async create(ctx: TenantContext, input: ContentInput, actor: Actor, file?: IncomingFile) {
      const data = withPublishedAt(cfg.prepareCreate ? await cfg.prepareCreate(ctx, input) : input);

      const created =
        cfg.media && file
          ? await mediaStorage.withUpload(ctx.tenantId, upload(ctx, file), (media) =>
              repo.create(ctx, { ...data, [cfg.media!.field]: media } as Partial<T>),
            )
          : await repo.create(ctx, data as Partial<T>);

      const id = String(created._id);
      await emit("content.created", ctx, actor, id);
      if (input.status === CONTENT_STATUS.PUBLISHED) await emit("content.published", ctx, actor, id);
      return service.getById(ctx, id, { publicOnly: false });
    },

    async update(ctx: TenantContext, id: string, input: ContentInput, actor: Actor, file?: IncomingFile) {
      const existing = await repo.findById(ctx, id, ["status", cfg.media?.field].filter(Boolean).join(" "));
      if (!existing) throw ApiError.notFound(cfg.label);

      const prepared = cfg.prepareUpdate ? await cfg.prepareUpdate(ctx, input, id) : input;
      const data = withPublishedAt(prepared, existing.status);

      if (cfg.media && file) {
        await mediaStorage.withUpload(ctx.tenantId, upload(ctx, file), (media) =>
          repo.updateById(ctx, id, { $set: { ...data, [cfg.media!.field]: media } }),
        );
        // The DB points at the new file now; the old one can go.
        await mediaStorage.remove(mediaOf(existing)?.public_id, ctx.tenantId);
      } else {
        await repo.updateById(ctx, id, { $set: data });
      }

      const statusChanged = Boolean(input.status && input.status !== existing.status);
      // A pure publish toggle is recorded as published/unpublished only.
      const otherFields = Object.keys(input).some((k) => k !== "status") || Boolean(file);
      if (otherFields || !statusChanged) await emit("content.updated", ctx, actor, id);
      if (statusChanged) {
        await emit(
          input.status === CONTENT_STATUS.PUBLISHED ? "content.published" : "content.unpublished",
          ctx,
          actor,
          id,
        );
      }
      return service.getById(ctx, id, { publicOnly: false });
    },

    /**
     * Manual ordering: `sortOrder = position` for each id. All-or-nothing:
     * if any id is unknown or belongs to another tenant, nothing changes (404).
     */
    async reorder(ctx: TenantContext, ids: string[], actor: Actor): Promise<{ updated: number }> {
      const owned = await repo.count(ctx, { _id: { $in: ids } });
      if (owned !== ids.length) throw ApiError.notFound(cfg.label);
      const updated = await repo.bulkSetByIds(
        ctx,
        ids.map((id, index) => ({ id, set: { sortOrder: index } })),
      );
      await emit("content.reordered", ctx, actor, undefined, { count: ids.length });
      return { updated };
    },

    async remove(ctx: TenantContext, id: string, actor: Actor): Promise<void> {
      const deleted = await repo.deleteById(ctx, id);
      if (!deleted) throw ApiError.notFound(cfg.label);
      await mediaStorage.remove(mediaOf(deleted)?.public_id, ctx.tenantId);
      for (const publicId of cfg.extraMediaIds?.(deleted) ?? []) {
        await mediaStorage.remove(publicId, ctx.tenantId);
      }
      await emit("content.deleted", ctx, actor, id);
    },
  };

  return service;
};

export type ContentService = ReturnType<typeof createContentService>;

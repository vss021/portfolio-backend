import { type FilterQuery, type Model, type UpdateQuery } from "mongoose";

import { type TenantContext, toObjectId } from "@/shared/tenancy";

import { BaseRepository, DEFAULT_SELECT, type ListOptions, type Page, type WithId } from "./base.repository";

/**
 * Data access for TENANT-OWNED collections.
 *
 * Every method takes the trusted `TenantContext` first and ANDs `{ tenantId }`
 * into the filter, so another tenant's record is indistinguishable from a
 * missing one (callers answer 404). On create, `tenantId` always comes from
 * the context and overrides anything in the payload.
 *
 * The wrapped BaseRepository is private: there is no unscoped escape hatch.
 */
export class TenantRepository<T> {
  readonly #base: BaseRepository<T>;

  constructor(model: Model<T>) {
    this.#base = new BaseRepository(model);
  }

  #scope(ctx: TenantContext, filter: FilterQuery<T> = {}): FilterQuery<T> {
    // Spread first so a filter can never override the tenant.
    return { ...filter, tenantId: toObjectId(ctx.tenantId) };
  }

  #byId(ctx: TenantContext, id: string): FilterQuery<T> {
    return this.#scope(ctx, { _id: id });
  }

  findPage(ctx: TenantContext, opts: ListOptions<T>): Promise<Page<T>> {
    return this.#base.findPage({ ...opts, filter: this.#scope(ctx, opts.filter) });
  }

  findOne(ctx: TenantContext, filter: FilterQuery<T>, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.#base.findOne(this.#scope(ctx, filter), select);
  }

  findById(ctx: TenantContext, id: string, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.#base.findOne(this.#byId(ctx, id), select);
  }

  create(ctx: TenantContext, data: Partial<T>): Promise<WithId<T>> {
    return this.#base.create({ ...data, tenantId: toObjectId(ctx.tenantId) });
  }

  updateById(ctx: TenantContext, id: string, update: UpdateQuery<T>): Promise<WithId<T> | null> {
    return this.#base.updateOne(this.#byId(ctx, id), update);
  }

  /** Many `$set`s by id in one round trip; every filter is tenant-scoped. Returns matched count. */
  bulkSetByIds(ctx: TenantContext, updates: { id: string; set: Record<string, unknown> }[]): Promise<number> {
    return this.#base.bulkSet(updates.map(({ id, set }) => ({ filter: this.#byId(ctx, id), set })));
  }

  deleteById(ctx: TenantContext, id: string): Promise<WithId<T> | null> {
    return this.#base.deleteOne(this.#byId(ctx, id));
  }

  count(ctx: TenantContext, filter: FilterQuery<T> = {}): Promise<number> {
    return this.#base.count(this.#scope(ctx, filter));
  }

  async exists(ctx: TenantContext, filter: FilterQuery<T>): Promise<boolean> {
    return (await this.findOne(ctx, filter, "_id")) !== null;
  }
}

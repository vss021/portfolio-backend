import { Model } from "mongoose";
import type { FilterQuery, UpdateQuery } from "mongoose";
import { BaseRepository, DEFAULT_SELECT, ListOptions, PaginatedResult, WithId } from "./BaseRepository";
import { TenantContext, toObjectId } from "./tenancy";

/**
 * Data access for TENANT-OWNED collections.
 *
 * Every method takes the trusted `TenantContext` as its first argument and
 * ANDs `{ tenantId }` into the filter, so a record belonging to another
 * tenant is indistinguishable from a missing one (callers return 404).
 * `tenantId` on create always comes from the context, overriding anything
 * in the payload.
 *
 * The underlying BaseRepository is private: there is no unscoped escape hatch.
 */
export class TenantRepository<T> {
  readonly #base: BaseRepository<T>;

  constructor(model: Model<T>) {
    this.#base = new BaseRepository(model);
  }

  #scope(ctx: TenantContext, filter: FilterQuery<T> = {}): FilterQuery<T> {
    // Spread first so a filter can never override the tenant.
    return { ...filter, tenantId: toObjectId(ctx.tenantId) } as FilterQuery<T>;
  }

  findPaginated(ctx: TenantContext, opts: ListOptions<T>): Promise<PaginatedResult<T>> {
    return this.#base.findPaginated({ ...opts, filter: this.#scope(ctx, opts.filter) });
  }

  findOne(ctx: TenantContext, filter: FilterQuery<T>, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.#base.findOne(this.#scope(ctx, filter), select);
  }

  findById(ctx: TenantContext, id: string, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.findOne(ctx, { _id: id } as FilterQuery<T>, select);
  }

  create(ctx: TenantContext, data: Partial<T>): Promise<WithId<T>> {
    return this.#base.create({ ...data, tenantId: toObjectId(ctx.tenantId) } as Partial<T>);
  }

  updateById(ctx: TenantContext, id: string, update: UpdateQuery<T>): Promise<WithId<T> | null> {
    return this.#base.updateOne(this.#scope(ctx, { _id: id } as FilterQuery<T>), update);
  }

  deleteById(ctx: TenantContext, id: string): Promise<WithId<T> | null> {
    return this.#base.deleteOne(this.#scope(ctx, { _id: id } as FilterQuery<T>));
  }

  count(ctx: TenantContext, filter: FilterQuery<T> = {}): Promise<number> {
    return this.#base.count(this.#scope(ctx, filter));
  }

  async exists(ctx: TenantContext, filter: FilterQuery<T>): Promise<boolean> {
    return (await this.findOne(ctx, filter, "_id")) !== null;
  }
}

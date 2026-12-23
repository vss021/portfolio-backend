import { type FilterQuery, type Model, type Types, type UpdateQuery } from "mongoose";

import { type PaginationMeta } from "@/shared/http/respond";

export type WithId<T> = T & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date };

export interface ListOptions<T> {
  filter?: FilterQuery<T>;
  page: number;
  limit: number;
  sort?: Record<string, 1 | -1>;
  select?: string;
}

export interface Page<T> {
  items: WithId<T>[];
  meta: PaginationMeta;
}

export const DEFAULT_SELECT = "-__v";

/**
 * Generic data access for PLATFORM-scoped collections (users, tenants, keys,
 * audit events). Tenant-owned collections must use `TenantRepository`, which
 * wraps this class and never exposes an unscoped method.
 *
 * Reads use `.lean()` (plain objects, much cheaper than hydrated documents);
 * writes always run schema validators.
 */
export class BaseRepository<T> {
  constructor(protected readonly model: Model<T>) {}

  async findPage({
    filter = {},
    page,
    limit,
    sort = { createdAt: -1 },
    select = DEFAULT_SELECT,
  }: ListOptions<T>): Promise<Page<T>> {
    // Same filter → same index for both queries; they run concurrently.
    const [items, total] = await Promise.all([
      this.model
        .find(filter)
        .select(select)
        .sort({ ...sort, _id: -1 }) // tie-breaker keeps page boundaries stable
        .skip((page - 1) * limit)
        .limit(limit)
        .lean<WithId<T>[]>()
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      items,
      meta: { page, limit, total, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  findOne(filter: FilterQuery<T>, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.model.findOne(filter).select(select).lean<WithId<T>>().exec();
  }

  findById(id: string, select = DEFAULT_SELECT): Promise<WithId<T> | null> {
    return this.findOne({ _id: id }, select);
  }

  async create(data: Partial<T>): Promise<WithId<T>> {
    const doc = await this.model.create(data);
    const { __v: _version, ...plain } = doc.toObject() as WithId<T> & { __v?: number };
    return plain as WithId<T>;
  }

  updateOne(
    filter: FilterQuery<T>,
    update: UpdateQuery<T>,
    select = DEFAULT_SELECT,
  ): Promise<WithId<T> | null> {
    return this.model
      .findOneAndUpdate(filter, update, { new: true, runValidators: true })
      .select(select)
      .lean<WithId<T>>()
      .exec();
  }

  updateById(id: string, update: UpdateQuery<T>): Promise<WithId<T> | null> {
    return this.updateOne({ _id: id }, update);
  }

  /**
   * One round trip for many `$set` updates (each with its own filter).
   * Returns how many documents matched.
   */
  async bulkSet(updates: { filter: FilterQuery<T>; set: Record<string, unknown> }[]): Promise<number> {
    if (!updates.length) return 0;
    const res = await this.model.bulkWrite(
      updates.map(({ filter, set }) => ({
        updateOne: { filter, update: { $set: set } },
      })) as Parameters<Model<T>["bulkWrite"]>[0],
      { ordered: false },
    );
    return res.matchedCount;
  }

  deleteOne(filter: FilterQuery<T>): Promise<WithId<T> | null> {
    return this.model.findOneAndDelete(filter).lean<WithId<T>>().exec();
  }

  count(filter: FilterQuery<T> = {}): Promise<number> {
    return this.model.countDocuments(filter).exec();
  }
}

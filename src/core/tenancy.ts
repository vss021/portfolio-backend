import { Schema, Types } from "mongoose";

/**
 * Trusted tenant context. Created ONLY by `resolvePublicTenant` (from a
 * verified publishable key) or `requireTenantAccess` (from a verified
 * session) – never from request bodies, query strings or arbitrary headers.
 */
export interface TenantContext {
  readonly tenantId: string;
  readonly source: "session" | "publishable_key" | "legacy_default";
  readonly keyId?: string;
}

export class TenantScopeError extends Error {
  constructor(operation: string, model: string) {
    super(`Tenant isolation violation: ${model}.${operation} executed without a tenantId filter.`);
    this.name = "TenantScopeError";
  }
}

const GUARDED_QUERIES = [
  "find",
  "findOne",
  "countDocuments",
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "findOneAndDelete",
  "findOneAndReplace",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "distinct",
] as const;

/**
 * Makes a schema tenant-owned:
 *  - required, immutable `tenantId` (each model declares its own compound
 *    index with `tenantId` as the leading key, matching its query shape)
 *  - FAIL-CLOSED guard: any query or aggregate that does not filter on
 *    `tenantId` throws instead of silently reading/writing across tenants.
 *
 * Migrations that legitimately span tenants use the native driver
 * (`Model.collection`), which bypasses Mongoose middleware by design.
 */
export const tenantScopedPlugin = (schema: Schema): void => {
  schema.add({
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true, immutable: true },
  });

  for (const op of GUARDED_QUERIES) {
    schema.pre(op, function () {
      const filter = this.getFilter() as Record<string, unknown>;
      if (filter.tenantId === undefined || filter.tenantId === null) {
        throw new TenantScopeError(op, this.model.modelName);
      }
    });
  }

  schema.pre("aggregate", function () {
    const first = this.pipeline()[0] as { $match?: Record<string, unknown> } | undefined;
    if (!first?.$match?.tenantId) {
      throw new TenantScopeError("aggregate", "Model");
    }
  });
};

export const toObjectId = (id: string | Types.ObjectId): Types.ObjectId =>
  typeof id === "string" ? new Types.ObjectId(id) : id;

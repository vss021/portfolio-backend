import { Schema } from "mongoose";

import { TenantScopeError } from "./tenant-context";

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
 *  - adds a required, immutable `tenantId` (each model declares its own
 *    compound index with `tenantId` as the leading key)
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
    const [first] = this.pipeline() as { $match?: Record<string, unknown> }[];
    if (!first?.$match?.tenantId) throw new TenantScopeError("aggregate", "Model");
  });
};

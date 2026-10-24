import { Types } from "mongoose";

/**
 * Trusted tenant scope for the current request.
 *
 * Created ONLY by `resolvePublicTenant` (from a verified publishable key) or
 * `requireTenantAccess` (from a verified session); never from request
 * bodies, query strings or arbitrary headers.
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

export const toObjectId = (id: string | Types.ObjectId): Types.ObjectId =>
  typeof id === "string" ? new Types.ObjectId(id) : id;

import type { Role } from "@/shared/rbac";
import type { TenantContext } from "@/shared/tenancy";

/** The authenticated principal, attached by `authenticate`. */
export interface AuthUser {
  id: string;
  role: Role;
  /** Set for tenant-bound roles (client_admin); never for super_admin. */
  tenantId?: string;
  /** Server-side session id (JWT `jti`) of the current request. */
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      /** Correlation id, also returned as `X-Request-Id`. Set by `requestContext`. */
      id: string;
      /** Set by `authenticate`. */
      user?: AuthUser;
      /** Trusted tenant scope. Set only by `resolvePublicTenant` / `requireTenantAccess`. */
      tenantContext?: TenantContext;
    }
  }
}

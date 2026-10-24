import type { Role } from "../constants/roles";
import type { TenantContext } from "../core/tenancy";

export interface AuthUser {
  id: string;
  role: Role;
  /** Set for tenant-bound roles (client_admin); never for super_admin. */
  tenantId?: string;
}

declare global {
  namespace Express {
    interface Request {
      /** Correlation id, also returned as the `X-Request-Id` header. */
      id: string;
      /** Set by `authenticate`. */
      user?: AuthUser;
      /** Trusted tenant scope. Set only by `resolvePublicTenant` / `requireTenantAccess`. */
      tenantContext?: TenantContext;
    }
  }
}

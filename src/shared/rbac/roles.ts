import { type Permission, PERMISSIONS } from "./permissions";

/**
 * Application roles. A role is a bundle of permissions; routes check
 * permissions, never role names. Tenant ownership is checked separately
 * (see `requireTenantAccess`) and is never inferred from a role.
 */
export const ROLES = {
  SUPER_ADMIN: "super_admin", // platform operator – no routine tenant-content access
  CLIENT_ADMIN: "client_admin", // administrator of exactly one tenant
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
export const ROLE_VALUES = Object.values(ROLES) as [Role, ...Role[]];

const P = PERMISSIONS;

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  [ROLES.SUPER_ADMIN]: [
    P.PLATFORM_DASHBOARD_READ,
    P.LEADS_READ,
    P.LEADS_MANAGE,
    P.ONBOARDING_MANAGE,
    P.TENANTS_READ_ANY,
    P.TENANTS_MANAGE_ANY,
    P.TENANT_KEY_READ,
    P.TENANT_KEY_ROTATE,
    P.USERS_MANAGE_PLATFORM,
    P.AUDIT_READ_PLATFORM,
    P.PROFILE_MANAGE_SELF,
  ],
  [ROLES.CLIENT_ADMIN]: [
    P.TENANT_DASHBOARD_READ,
    P.PORTFOLIO_READ,
    P.PORTFOLIO_WRITE,
    P.PORTFOLIO_PUBLISH,
    P.MESSAGES_READ,
    P.MESSAGES_DELETE,
    P.TENANT_KEY_READ,
    P.TENANT_KEY_MANAGE_OWN,
    P.AUDIT_READ_TENANT,
    P.PROFILE_MANAGE_SELF,
  ],
};

export const hasPermission = (role: Role, permission: Permission): boolean =>
  ROLE_PERMISSIONS[role]?.includes(permission) ?? false;

export const permissionsFor = (role: Role): readonly Permission[] => ROLE_PERMISSIONS[role] ?? [];

/** Roles whose accounts belong to exactly one tenant. */
export const TENANT_ROLES: readonly Role[] = [ROLES.CLIENT_ADMIN];

/** Central permission registry (PRD §3.2). Add new permissions here only. */
export const PERMISSIONS = {
  // Platform (Super Admin)
  PLATFORM_DASHBOARD_READ: "platform:dashboard:read",
  LEADS_READ: "leads:read",
  LEADS_MANAGE: "leads:manage",
  ONBOARDING_MANAGE: "onboarding:manage",
  TENANTS_READ_ANY: "tenants:read:any",
  TENANTS_MANAGE_ANY: "tenants:manage:any",
  USERS_MANAGE_PLATFORM: "users:manage:platform",
  AUDIT_READ_PLATFORM: "audit:read:platform",

  // Tenant (Client Admin, always combined with a tenant-scope check)
  TENANT_DASHBOARD_READ: "tenant:dashboard:read",
  PORTFOLIO_READ: "portfolio:read",
  PORTFOLIO_WRITE: "portfolio:write",
  PORTFOLIO_PUBLISH: "portfolio:publish",
  MESSAGES_READ: "messages:read",
  MESSAGES_DELETE: "messages:delete",
  AUDIT_READ_TENANT: "audit:read:tenant",
  /** Rotate the OWN tenant's key, set its allowed origins, end a rotated key's grace early. */
  TENANT_KEY_MANAGE_OWN: "tenant:key:manage:own",

  // Shared
  TENANT_KEY_READ: "tenant:key:read",
  TENANT_KEY_ROTATE: "tenant:key:rotate",
  PROFILE_MANAGE_SELF: "profile:manage:self",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

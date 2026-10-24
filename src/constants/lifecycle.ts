/**
 * Tenant service lifecycle (PRD §4.4). Kept separate from the sales/lead
 * lifecycle (added in Phase 2) and from per-content publishing state.
 */
export const TENANT_STATUS = {
  PROVISIONING: "provisioning",
  ACTIVE: "active",
  SUSPENDED: "suspended",
  OFFBOARDING: "offboarding",
  ARCHIVED: "archived",
} as const;

export type TenantStatus = (typeof TENANT_STATUS)[keyof typeof TENANT_STATUS];
export const TENANT_STATUS_VALUES = Object.values(TENANT_STATUS) as [TenantStatus, ...TenantStatus[]];

const S = TENANT_STATUS;

export const TENANT_TRANSITIONS: Readonly<Record<TenantStatus, readonly TenantStatus[]>> = {
  [S.PROVISIONING]: [S.ACTIVE, S.ARCHIVED],
  [S.ACTIVE]: [S.SUSPENDED, S.OFFBOARDING],
  [S.SUSPENDED]: [S.ACTIVE, S.OFFBOARDING],
  [S.OFFBOARDING]: [S.ARCHIVED, S.ACTIVE],
  [S.ARCHIVED]: [],
};

export const canTransitionTenant = (from: TenantStatus, to: TenantStatus): boolean =>
  TENANT_TRANSITIONS[from].includes(to);

/**
 * What each status allows. Public visibility additionally requires the
 * tenant's `publicAccessEnabled` switch (decision D4).
 *
 * `provisioning` allows dashboard writes so the client can fill in content
 * before go-live (plan §1.3-C).
 */
export const TENANT_ACCESS_POLICY: Readonly<
  Record<TenantStatus, { dashboardRead: boolean; dashboardWrite: boolean; publicRead: boolean }>
> = {
  [S.PROVISIONING]: { dashboardRead: true, dashboardWrite: true, publicRead: false },
  [S.ACTIVE]: { dashboardRead: true, dashboardWrite: true, publicRead: true },
  [S.SUSPENDED]: { dashboardRead: true, dashboardWrite: false, publicRead: true },
  [S.OFFBOARDING]: { dashboardRead: true, dashboardWrite: false, publicRead: false },
  [S.ARCHIVED]: { dashboardRead: false, dashboardWrite: false, publicRead: false },
};

/** Publishing state shared by all portfolio content (PRD §4.5). */
export const CONTENT_STATUS = { DRAFT: "draft", PUBLISHED: "published" } as const;
export type ContentStatus = (typeof CONTENT_STATUS)[keyof typeof CONTENT_STATUS];
export const CONTENT_STATUS_VALUES = Object.values(CONTENT_STATUS) as [ContentStatus, ...ContentStatus[]];

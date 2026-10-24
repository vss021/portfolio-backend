/**
 * Tenant service lifecycle. Kept separate from the sales/lead lifecycle
 * (Phase 2) and from per-content publishing state.
 *
 *   provisioning ─▶ active ◀─▶ suspended
 *        │            │            │
 *        ▼            ▼            ▼
 *     archived ◀── offboarding ◀───┘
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

export interface TenantAccess {
  dashboardRead: boolean;
  dashboardWrite: boolean;
  publicRead: boolean;
}

/**
 * What each status allows. Public visibility additionally requires the
 * tenant's `publicAccessEnabled` switch. `provisioning` allows dashboard
 * writes so the client can prepare content before go-live.
 */
export const TENANT_ACCESS_POLICY: Readonly<Record<TenantStatus, TenantAccess>> = {
  [S.PROVISIONING]: { dashboardRead: true, dashboardWrite: true, publicRead: false },
  [S.ACTIVE]: { dashboardRead: true, dashboardWrite: true, publicRead: true },
  [S.SUSPENDED]: { dashboardRead: true, dashboardWrite: false, publicRead: true },
  [S.OFFBOARDING]: { dashboardRead: true, dashboardWrite: false, publicRead: false },
  [S.ARCHIVED]: { dashboardRead: false, dashboardWrite: false, publicRead: false },
};

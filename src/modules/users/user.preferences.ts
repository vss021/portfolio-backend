/**
 * Dashboard ("panel") preferences, stored per user so the console looks the
 * same on every device. The frontend mirrors these values in
 * `shared/config/panel-preferences.ts`.
 */
export const PANEL_THEMES = ["light", "dark", "system"] as const;
export const PANEL_ACCENTS = ["violet", "blue", "emerald", "rose", "amber", "slate"] as const;
export const PANEL_DENSITIES = ["comfortable", "compact"] as const;
export const PANEL_RADII = ["none", "small", "medium", "large"] as const;
export const PANEL_FONT_SIZES = ["small", "default", "large"] as const;
export const PANEL_SIDEBARS = ["expanded", "collapsed"] as const;
export const PANEL_HOUR_CYCLES = ["auto", "h12", "h24"] as const;

export interface PanelPreferences {
  theme: (typeof PANEL_THEMES)[number];
  accent: (typeof PANEL_ACCENTS)[number];
  density: (typeof PANEL_DENSITIES)[number];
  radius: (typeof PANEL_RADII)[number];
  fontSize: (typeof PANEL_FONT_SIZES)[number];
  sidebar: (typeof PANEL_SIDEBARS)[number];
  hourCycle: (typeof PANEL_HOUR_CYCLES)[number];
  /** Dashboard path opened after sign-in, e.g. "/dashboard/onboarding". */
  landingPage: string;
  reduceMotion: boolean;
}

export const DEFAULT_PREFERENCES: Readonly<PanelPreferences> = {
  theme: "dark",
  accent: "violet",
  density: "comfortable",
  radius: "medium",
  fontSize: "default",
  sidebar: "expanded",
  hourCycle: "auto",
  landingPage: "/dashboard",
  reduceMotion: false,
};

/** Stored preferences merged over the defaults (older accounts have none stored). */
export const resolvePreferences = (stored?: Partial<PanelPreferences> | null): PanelPreferences => ({
  ...DEFAULT_PREFERENCES,
  ...Object.fromEntries(Object.entries(stored ?? {}).filter(([, v]) => v !== undefined && v !== null)),
});

/** Users module: platform identities (email, password, role, tenant membership, profile, panel preferences). */
export {
  DEFAULT_PREFERENCES,
  PANEL_ACCENTS,
  PANEL_DENSITIES,
  PANEL_FONT_SIZES,
  PANEL_HOUR_CYCLES,
  PANEL_RADII,
  PANEL_SIDEBARS,
  PANEL_THEMES,
  type PanelPreferences,
} from "./user.preferences";
export { type ProfileChanges, toUserView, userService, type UserView } from "./user.service";
export type { IUser, UserDocument } from "./user.types";

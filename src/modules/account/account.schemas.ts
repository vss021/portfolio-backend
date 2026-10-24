import { z } from "zod";

import {
  PANEL_ACCENTS,
  PANEL_DENSITIES,
  PANEL_FONT_SIZES,
  PANEL_HOUR_CYCLES,
  PANEL_RADII,
  PANEL_SIDEBARS,
  PANEL_THEMES,
} from "@/modules/users";
import { email, requiredText } from "@/shared/validation";

/** Optional free text; `""` clears the stored value. */
const optionalText = (label: string, max: number) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters.`).optional();

const isTimeZone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const updateProfileSchema = z
  .object({
    fullName: requiredText("Full name", 100, 2),
    /** Changing the sign-in email requires `currentPassword`. */
    email: email.optional(),
    currentPassword: z.string().max(128).optional(),
    phone: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .regex(/^\+?[0-9 ()-]{7,20}$/, "Enter a valid phone number, e.g. +91 98765 43210."),
      ])
      .optional(),
    jobTitle: optionalText("Job title", 100),
    bio: optionalText("Bio", 500),
    timezone: z
      .union([z.literal(""), z.string().trim().refine(isTimeZone, "Choose a valid time zone.")])
      .optional(),
  })
  .strict();

export const updatePreferencesSchema = z
  .object({
    theme: z.enum(PANEL_THEMES).optional(),
    accent: z.enum(PANEL_ACCENTS).optional(),
    density: z.enum(PANEL_DENSITIES).optional(),
    radius: z.enum(PANEL_RADII).optional(),
    fontSize: z.enum(PANEL_FONT_SIZES).optional(),
    sidebar: z.enum(PANEL_SIDEBARS).optional(),
    hourCycle: z.enum(PANEL_HOUR_CYCLES).optional(),
    landingPage: z
      .string()
      .trim()
      .regex(/^\/dashboard(\/[a-z0-9-]+){0,3}$/, "Landing page must be a dashboard path.")
      .optional(),
    reduceMotion: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update." });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

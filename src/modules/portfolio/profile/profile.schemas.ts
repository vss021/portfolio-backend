import { z } from "zod";

import { formBoolean, optionalEmail, optionalHttpUrl, requiredText } from "@/shared/validation";

const phone = z
  .string()
  .trim()
  .regex(/^\+?[\d\s\-()]{7,20}$/, "Please provide a valid phone number.");

/** Every field optional: the dashboard sends only what changed. */
export const updateProfileSchema = z
  .object({
    fullName: requiredText("Full name", 100, 2),
    headline: z.string().trim().max(200),
    aboutMe: z.string().trim().max(5000),
    contactEmail: optionalEmail,
    phone: z.union([z.literal(""), phone]),
    showContactDetails: formBoolean,
    portfolioURL: optionalHttpUrl("Portfolio URL"),
    githubURL: optionalHttpUrl("GitHub URL"),
    instagramURL: optionalHttpUrl("Instagram URL"),
    twitterURL: optionalHttpUrl("Twitter URL"),
    linkedInURL: optionalHttpUrl("LinkedIn URL"),
    facebookURL: optionalHttpUrl("Facebook URL"),
    seoTitle: z.string().trim().max(70),
    seoDescription: z.string().trim().max(160),
  })
  .partial();

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const PROFILE_FILE_RULES = {
  avatar: { kind: "image", maxSizeMB: 3 },
  resume: { kind: "document", maxSizeMB: 5 },
} as const;

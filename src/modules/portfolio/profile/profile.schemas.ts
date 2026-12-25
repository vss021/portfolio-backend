import { z } from "zod";

import { formBoolean, optionalEmail, optionalHttpUrl, requiredText } from "@/shared/validation";

const phone = z
  .string()
  .trim()
  .regex(/^\+?[\d\s\-()]{7,20}$/, "Please provide a valid phone number.");

/** Multipart sends lists as a JSON string; JSON bodies send a real array. */
const parseJsonString = (v: unknown): unknown => {
  if (typeof v !== "string") return v;
  try {
    return JSON.parse(v) as unknown;
  } catch {
    return v;
  }
};

const titles = z.preprocess(
  parseJsonString,
  z
    .array(z.string().trim().min(1).max(60, "Each title must be at most 60 characters."))
    .max(10, "Add at most 10 titles."),
);

const services = z.preprocess(
  parseJsonString,
  z
    .array(
      z.object({
        title: requiredText("Service", 60, 2),
        description: z
          .string()
          .trim()
          .max(240, "Each description must be at most 240 characters.")
          .optional(),
      }),
    )
    .max(6, "Add at most 6 services."),
);

/** Every field optional: the dashboard sends only what changed. */
export const updateProfileSchema = z
  .object({
    fullName: requiredText("Full name", 100, 2),
    headline: z.string().trim().max(200),
    titles,
    aboutMe: z.string().trim().max(5000),
    services,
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
  avatar: { kind: "image", maxSizeMB: 10 },
  resume: { kind: "document", maxSizeMB: 10 },
} as const;

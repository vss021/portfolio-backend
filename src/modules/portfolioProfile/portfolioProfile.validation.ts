import { z } from "zod";
import { formBoolean, optionalHttpUrl, requiredText } from "../../core/validation";

const phone = z
  .string()
  .trim()
  .regex(/^\+?[\d\s\-()]{7,20}$/, "Please provide a valid phone number.");

export const updateProfileSchema = z
  .object({
    fullName: requiredText("Full name", 100, 2),
    headline: z.string().trim().max(200).optional(),
    aboutMe: z.string().trim().max(5000).optional(),
    contactEmail: z.union([z.literal(""), z.email("Please provide a valid email.")]).optional(),
    phone: z.union([z.literal(""), phone]).optional(),
    showContactDetails: formBoolean.optional(),
    portfolioURL: optionalHttpUrl("Portfolio URL"),
    githubURL: optionalHttpUrl("GitHub URL"),
    instagramURL: optionalHttpUrl("Instagram URL"),
    twitterURL: optionalHttpUrl("Twitter URL"),
    linkedInURL: optionalHttpUrl("LinkedIn URL"),
    facebookURL: optionalHttpUrl("Facebook URL"),
    seoTitle: z.string().trim().max(70).optional(),
    seoDescription: z.string().trim().max(160).optional(),
  })
  .partial();

/**
 * Legacy dashboard form (`/user/me/profile/update`) sends identity + profile
 * fields together: `email` is the login identity, the rest is profile.
 */
export const legacyUpdateProfileSchema = updateProfileSchema.extend({
  email: z.string().trim().toLowerCase().pipe(z.email("Please provide a valid email.")).optional(),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type LegacyUpdateProfileInput = z.infer<typeof legacyUpdateProfileSchema>;

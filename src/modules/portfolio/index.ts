/**
 * Portfolio module: everything a tenant publishes (profile, projects, skills,
 * timelines, software applications) and the contact-form inbox.
 */
export { type ContentResource } from "./content/content.resource";
export { messageController } from "./messages/message.controller";
export { listMessagesSchema, sendMessageSchema } from "./messages/message.schemas";
export {
  clientPortfolioRouter,
  CONTENT_RESOURCES,
  publicContactRouter,
  publicPortfolioRouter,
  tenantGuards,
} from "./portfolio.routes";
export { profileController, profileFilesOf } from "./profile/profile.controller";
export { PROFILE_FILE_RULES, type UpdateProfileInput, updateProfileSchema } from "./profile/profile.schemas";
export { profileService } from "./profile/profile.service";
export { slugify } from "./projects/project.service";

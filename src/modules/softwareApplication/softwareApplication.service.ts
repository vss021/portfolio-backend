import { createContentService } from "../../core/contentService";
import { ISoftwareApplication, SoftwareApplication } from "./softwareApplication.model";

export const softwareApplicationService = createContentService<ISoftwareApplication>(SoftwareApplication, {
  label: "Software application",
  searchFields: ["name"],
  publicSelect: "name svg.url sortOrder createdAt",
  media: { field: "svg", kind: "software-applications" },
});

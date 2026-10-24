import { createContentService } from "../content/content.service";
import { type ISoftwareApplication, SoftwareApplication } from "./software-application.model";

export const softwareApplicationService = createContentService<ISoftwareApplication>(SoftwareApplication, {
  label: "Software application",
  searchFields: ["name"],
  publicSelect: "name svg.url sortOrder createdAt",
  media: { field: "svg", kind: "software-applications" },
});

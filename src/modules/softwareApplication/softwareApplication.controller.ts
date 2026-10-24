import { createContentController } from "../../core/contentController";
import { softwareApplicationService } from "./softwareApplication.service";

export const softwareApplicationController = createContentController(softwareApplicationService, {
  label: "Software application",
  keys: { list: "softwareApplications", item: "softwareApplication" },
  fileField: "svg",
});

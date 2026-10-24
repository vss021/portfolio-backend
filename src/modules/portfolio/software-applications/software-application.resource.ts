import { createContentController } from "../content/content.controller";
import { type ContentResource, singleFile } from "../content/content.resource";
import {
  createSoftwareApplicationSchema,
  listSoftwareApplicationsSchema,
  updateSoftwareApplicationSchema,
} from "./software-application.schemas";
import { softwareApplicationService } from "./software-application.service";

export const softwareApplicationResource: ContentResource = {
  path: "/software-applications",
  controller: createContentController(softwareApplicationService, {
    label: "Software application",
    fileField: "svg",
  }),
  schemas: {
    list: listSoftwareApplicationsSchema,
    create: createSoftwareApplicationSchema,
    update: updateSoftwareApplicationSchema,
  },
  files: singleFile("svg", "icon", 1),
};

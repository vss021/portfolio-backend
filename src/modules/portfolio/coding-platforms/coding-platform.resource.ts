import { createContentController } from "../content/content.controller";
import { type ContentResource, singleFile } from "../content/content.resource";
import {
  createCodingPlatformSchema,
  listCodingPlatformsSchema,
  updateCodingPlatformSchema,
} from "./coding-platform.schemas";
import { codingPlatformService } from "./coding-platform.service";

export const codingPlatformResource: ContentResource = {
  path: "/coding-platforms",
  controller: createContentController(codingPlatformService, {
    label: "Coding platform",
    fileField: "icon",
  }),
  schemas: {
    list: listCodingPlatformsSchema,
    create: createCodingPlatformSchema,
    update: updateCodingPlatformSchema,
  },
  files: singleFile("icon", "image", 2),
};

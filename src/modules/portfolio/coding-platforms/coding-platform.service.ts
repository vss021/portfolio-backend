import { createContentService } from "../content/content.service";
import { CodingPlatform, type ICodingPlatform } from "./coding-platform.model";

export const codingPlatformService = createContentService<ICodingPlatform>(CodingPlatform, {
  label: "Coding platform",
  searchFields: ["name"],
  publicSelect: "name profileUrl highlight description icon.url sortOrder createdAt",
  media: { field: "icon", kind: "coding-platforms" },
});

import { createContentController } from "../content/content.controller";
import { type ContentResource } from "../content/content.resource";
import { createTimelineSchema, listTimelinesSchema, updateTimelineSchema } from "./timeline.schemas";
import { timelineService } from "./timeline.service";

export const timelineResource: ContentResource = {
  path: "/timelines",
  controller: createContentController(timelineService, { label: "Timeline" }),
  schemas: { list: listTimelinesSchema, create: createTimelineSchema, update: updateTimelineSchema },
};

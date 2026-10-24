import { createContentController } from "../../core/contentController";
import { timelineService } from "./timeline.service";

export const timelineController = createContentController(timelineService, {
  label: "Timeline",
  keys: { list: "timelines", item: "timeline" },
});

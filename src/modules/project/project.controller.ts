import { createContentController } from "../../core/contentController";
import { projectService } from "./project.service";

export const projectController = createContentController(projectService, {
  label: "Project",
  keys: { list: "projects", item: "project" },
  fileField: "projectBanner",
  hasSlug: true,
});

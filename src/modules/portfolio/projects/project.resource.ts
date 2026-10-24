import { createContentController } from "../content/content.controller";
import { type ContentResource, singleFile } from "../content/content.resource";
import { createProjectSchema, listProjectsSchema, updateProjectSchema } from "./project.schemas";
import { projectService } from "./project.service";

export const projectResource: ContentResource = {
  path: "/projects",
  controller: createContentController(projectService, {
    label: "Project",
    fileField: "projectBanner",
    hasSlug: true,
  }),
  schemas: { list: listProjectsSchema, create: createProjectSchema, update: updateProjectSchema },
  files: singleFile("projectBanner", "image", 5),
};

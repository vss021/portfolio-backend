import { createContentController } from "../content/content.controller";
import { type ContentResource, singleFile } from "../content/content.resource";
import { createSkillSchema, listSkillsSchema, updateSkillSchema } from "./skill.schemas";
import { skillService } from "./skill.service";

export const skillResource: ContentResource = {
  path: "/skills",
  controller: createContentController(skillService, { label: "Skill", fileField: "svg" }),
  schemas: { list: listSkillsSchema, create: createSkillSchema, update: updateSkillSchema },
  files: singleFile("svg", "icon", 1),
};

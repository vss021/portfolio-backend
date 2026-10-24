import { createContentService } from "../content/content.service";
import { type ISkill, Skill } from "./skill.model";

export const skillService = createContentService<ISkill>(Skill, {
  label: "Skill",
  searchFields: ["title"],
  publicSelect: "title proficiency svg.url sortOrder createdAt",
  media: { field: "svg", kind: "skills" },
});

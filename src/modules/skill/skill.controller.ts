import { createContentController } from "../../core/contentController";
import { skillService } from "./skill.service";

export const skillController = createContentController(skillService, {
  label: "Skill",
  keys: { list: "skills", item: "skill" },
  fileField: "svg",
});

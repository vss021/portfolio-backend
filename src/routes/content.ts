import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { createContentController } from "../core/contentController";
import { FileRule } from "../middlewares/upload.middleware";
import { projectController } from "../modules/project/project.controller";
import * as projectV from "../modules/project/project.validation";
import { skillController } from "../modules/skill/skill.controller";
import * as skillV from "../modules/skill/skill.validation";
import { softwareApplicationController } from "../modules/softwareApplication/softwareApplication.controller";
import * as appV from "../modules/softwareApplication/softwareApplication.validation";
import { timelineController } from "../modules/timeline/timeline.controller";
import * as timelineV from "../modules/timeline/timeline.validation";

/** Everything a route family needs to expose one content resource. */
export interface ContentResource {
  path: string;
  legacyPaths: string[];
  controller: ReturnType<typeof createContentController>;
  listQuery: z.ZodType;
  create: z.ZodType;
  update: z.ZodType;
  files?: { create: Record<string, FileRule>; update: Record<string, FileRule> };
}

const file = (field: string, kind: FileRule["kind"], maxSizeMB: number) => ({
  create: { [field]: { kind, required: true, maxSizeMB } },
  update: { [field]: { kind, maxSizeMB } },
});

export const CONTENT_RESOURCES: ContentResource[] = [
  {
    path: "/projects",
    legacyPaths: ["/project", "/projects"],
    controller: projectController,
    listQuery: projectV.projectListQuerySchema,
    create: projectV.createProjectSchema,
    update: projectV.updateProjectSchema,
    files: file("projectBanner", "image", 5),
  },
  {
    path: "/skills",
    legacyPaths: ["/skill", "/skills"],
    controller: skillController,
    listQuery: skillV.skillListQuerySchema,
    create: skillV.createSkillSchema,
    update: skillV.updateSkillSchema,
    files: file("svg", "icon", 1),
  },
  {
    path: "/timelines",
    legacyPaths: ["/timeline", "/timelines"],
    controller: timelineController,
    listQuery: timelineV.timelineListQuerySchema,
    create: timelineV.createTimelineSchema,
    update: timelineV.updateTimelineSchema,
  },
  {
    path: "/software-applications",
    legacyPaths: ["/softwareapplication", "/software-applications"],
    controller: softwareApplicationController,
    listQuery: appV.applicationListQuerySchema,
    create: appV.createApplicationSchema,
    update: appV.updateApplicationSchema,
    files: file("svg", "icon", 1),
  },
];

/**
 * The legacy dashboard has no publish UI, so content it creates is published
 * immediately, as before. New /client endpoints default to draft.
 */
export const legacyPublishedByDefault = (req: Request, _res: Response, next: NextFunction): void => {
  if (req.body && typeof req.body === "object" && req.body.status === undefined) req.body.status = "published";
  next();
};

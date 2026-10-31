import { createContentService } from "../content/content.service";
import { type ITimeline, Timeline } from "./timeline.model";

export const timelineService = createContentService<ITimeline>(Timeline, {
  label: "Timeline",
  searchFields: ["title"],
  publicSelect: "kind title organization organizationUrl description timeline sortOrder createdAt",

  // The API accepts flat `from`/`to`; storage nests them under `timeline`.
  prepareCreate: (_ctx, { from, to, ...rest }) => ({
    ...rest,
    timeline: { from, ...(to ? { to } : {}) },
  }),

  // Dotted paths so a partial update does not wipe the other bound.
  prepareUpdate: (_ctx, { from, to, ...rest }) => ({
    ...rest,
    ...(from !== undefined && { "timeline.from": from }),
    ...(to !== undefined && { "timeline.to": to }),
  }),
});

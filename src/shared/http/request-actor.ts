import { type Request } from "express";

import { type Actor } from "@/shared/events";

/** Who is performing the current request, for services and audit events. */
export const actorOf = (req: Pick<Request, "user" | "id">): Actor => ({
  userId: req.user?.id,
  requestId: req.id,
});

import { Router } from "express";

import { isDatabaseReady } from "@/config/database";
import { env } from "@/config/env";

/**
 * Liveness (`/health`): the process is up.
 * Readiness (`/health/ready`): it can serve traffic (database connected).
 * Production answers with status only: environment and uptime help attackers
 * fingerprint deploys and are only useful while developing.
 */
export const healthRouter = Router()
  .get("/", (_req, res) => {
    res.json({
      success: true,
      status: "ok",
      ...(!env.isProduction && { environment: env.NODE_ENV, uptime: Math.round(process.uptime()) }),
    });
  })
  .get("/ready", (_req, res) => {
    const ready = isDatabaseReady();
    res.status(ready ? 200 : 503).json({ success: ready, database: ready ? "connected" : "disconnected" });
  });

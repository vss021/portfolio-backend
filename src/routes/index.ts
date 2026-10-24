import { Router } from "express";
import { isDBReady } from "../config/db";
import { env } from "../config/env";
import { legacyRoute, noStore, originGuard, publicCors, strictCors } from "../middlewares/security.middleware";
import authRoutes from "./auth.routes";
import clientRoutes from "./client.routes";
import legacyRoutes from "./legacy.routes";
import publicRoutes from "./public.routes";

const router = Router();

// Liveness: the process is up. Readiness: it can actually serve traffic.
router.get("/health", publicCors, (_req, res) => {
  res.json({ success: true, status: "ok", environment: env.NODE_ENV, uptime: Math.round(process.uptime()) });
});
router.get("/health/ready", publicCors, (_req, res) => {
  const ready = isDBReady();
  res.status(ready ? 200 : 503).json({ success: ready, database: ready ? "connected" : "disconnected" });
});

/**
 * Route families (plan §2.2). Each family owns its CORS + CSRF policy:
 *   /public  – any origin, NO credentials, tenant from publishable key
 *   /auth    – strict allowlist + credentials + CSRF origin guard
 *   /client  – strict allowlist + credentials + CSRF origin guard, tenant from session
 *   legacy   – strict (the current frontend sends cookies), deprecated
 */
router.use("/public", publicCors, publicRoutes);
router.use("/auth", strictCors, originGuard, noStore, authRoutes);
router.use("/client", strictCors, originGuard, noStore, clientRoutes);
router.use(strictCors, originGuard, legacyRoute, legacyRoutes);

export default router;

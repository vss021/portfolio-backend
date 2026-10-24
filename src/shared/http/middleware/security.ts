import cors from "cors";
import { type NextFunction, type Request, type Response } from "express";

import { env } from "@/config/env";
import { ApiError } from "@/shared/http/api-error";

// ── Input hardening ──────────────────────────────────────────────────────────

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const scrub = (value: unknown): void => {
  if (Array.isArray(value)) {
    value.forEach(scrub);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    // `$gt`, `$where`, `a.b` and prototype-pollution keys are never legitimate input.
    if (key.startsWith("$") || key.includes(".") || FORBIDDEN_KEYS.has(key)) delete obj[key];
    else scrub(obj[key]);
  }
};

/** Defence-in-depth against NoSQL operator injection (Zod validation is the first line). */
export const sanitizeInput = (req: Request, _res: Response, next: NextFunction): void => {
  scrub(req.body);
  scrub(req.query);
  scrub(req.params);
  next();
};

// ── CORS: one policy per route family ────────────────────────────────────────

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Dashboard origin allowlist. Production: exact match only. Development:
 * any loopback origin is also accepted, because http://localhost:5173 and
 * http://127.0.0.1:5173 are different origins to the browser but the same app.
 */
export const isAllowedOrigin = (origin: string): boolean => {
  if (env.CORS_ORIGINS.includes(origin)) return true;
  if (env.isProduction) return false;
  try {
    return LOOPBACK_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
};

// Browsers cache preflight answers. In development a cached answer can outlive
// a server restart and look like a phantom CORS error, so it is disabled there.
const PREFLIGHT_MAX_AGE = env.isProduction ? 600 : 0;

/** Dashboard families (/auth, /client, legacy): exact-origin allowlist, cookies allowed. */
export const strictCors = cors({
  origin: (origin, cb) => {
    if (!origin || isAllowedOrigin(origin)) {
      cb(null, true);
      return;
    }
    cb(new ApiError("ORIGIN_NOT_ALLOWED", "Origin not allowed by CORS."));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Portfolio-Key"],
  exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy", "Deprecation"],
  maxAge: PREFLIGHT_MAX_AGE,
});

/**
 * Public portfolio API: client sites live on arbitrary domains, so any origin
 * may call it, but WITHOUT credentials; cookies are never sent or honoured.
 * Per-key origin checks happen in `resolvePublicTenant`.
 */
export const publicCors = cors({
  origin: true,
  credentials: false,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "X-Portfolio-Key", "X-Request-Id"],
  exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy"],
  maxAge: PREFLIGHT_MAX_AGE,
});

const PUBLIC_PATHS = ["/api/v1/public", "/api/v1/health"];

/**
 * Applies the right CORS policy by path, as the FIRST middleware of the app,
 * so every response (including preflights, 429s, 404s and early errors)
 * carries correct CORS headers. Otherwise the browser masks the real error
 * as a generic CORS failure.
 */
export const corsPolicy = (req: Request, res: Response, next: NextFunction): void => {
  const isPublic = PUBLIC_PATHS.some((p) => req.path === p || req.path.startsWith(`${p}/`));
  (isPublic ? publicCors : strictCors)(req, res, next);
};

// ── CSRF ─────────────────────────────────────────────────────────────────────

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for cookie-authenticated families: browsers always send
 * `Origin` on cross-site state-changing requests, so unknown origins are
 * rejected. Requests without `Origin` (curl, servers) carry no browser cookies.
 */
export const originGuard = (req: Request, _res: Response, next: NextFunction): void => {
  const origin = req.headers.origin;
  if (!SAFE_METHODS.has(req.method) && origin && !isAllowedOrigin(origin)) {
    next(new ApiError("ORIGIN_NOT_ALLOWED", "Request origin is not allowed."));
    return;
  }
  next();
};

// ── HTTP caching ─────────────────────────────────────────────────────────────

/**
 * Short shared caching for public reads. `Vary: X-Portfolio-Key` is mandatory:
 * without it a CDN could serve Tenant A's response to Tenant B for the same URL.
 */
export const publicCache =
  (maxAgeSeconds = 60) =>
  (req: Request, res: Response, next: NextFunction): void => {
    res.vary("X-Portfolio-Key");
    res.vary("Origin");
    const sessionBound =
      Boolean(req.headers.authorization) || Boolean((req.cookies as Record<string, unknown>).token);
    res.set(
      "Cache-Control",
      req.method === "GET" && !sessionBound
        ? `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds * 5}`
        : "private, no-store",
    );
    next();
  };

/** Session-bound responses must never be stored by shared caches. */
export const noStore = (_req: Request, res: Response, next: NextFunction): void => {
  res.set("Cache-Control", "private, no-store");
  next();
};

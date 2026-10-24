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

/** Dashboard families (/auth, /client, legacy): exact-origin allowlist, cookies allowed. */
export const strictCors = cors({
  origin: (origin, cb) => {
    if (!origin || env.CORS_ORIGINS.includes(origin)) {
      cb(null, true);
      return;
    }
    cb(new ApiError("ORIGIN_NOT_ALLOWED", "Origin not allowed by CORS."));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Portfolio-Key"],
  exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy", "Deprecation"],
  maxAge: 600,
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
  maxAge: 600,
});

// ── CSRF ─────────────────────────────────────────────────────────────────────

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for cookie-authenticated families: browsers always send
 * `Origin` on cross-site state-changing requests, so unknown origins are
 * rejected. Requests without `Origin` (curl, servers) carry no browser cookies.
 */
export const originGuard = (req: Request, _res: Response, next: NextFunction): void => {
  const origin = req.headers.origin;
  if (!SAFE_METHODS.has(req.method) && origin && !env.CORS_ORIGINS.includes(origin)) {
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

import cors from "cors";
import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const scrub = (value: unknown): void => {
  if (Array.isArray(value)) return value.forEach(scrub);
  if (!isPlainObject(value)) return;
  for (const key of Object.keys(value)) {
    // `$gt`, `$where`, `a.b` and prototype-pollution keys are never legitimate input.
    if (key.startsWith("$") || key.includes(".") || key === "__proto__" || key === "constructor" || key === "prototype") {
      delete value[key];
    } else {
      scrub(value[key]);
    }
  }
};

/** Defence-in-depth against NoSQL operator injection (Zod is the first line). */
export const sanitizeInput = (req: Request, _res: Response, next: NextFunction): void => {
  scrub(req.body);
  scrub(req.query);
  scrub(req.params);
  next();
};

/**
 * Credentialed CORS for the dashboard families (/auth, /client, /admin and
 * legacy aliases): exact-origin allowlist, cookies allowed.
 */
export const strictCors = cors({
  origin: (origin, cb) => {
    if (!origin || env.CORS_ORIGINS.includes(origin)) return cb(null, true);
    cb(ApiError.forbidden("Origin not allowed by CORS."));
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Portfolio-Key"],
  exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy", "Deprecation"],
  maxAge: 600,
});

/**
 * Public portfolio API: client frontends live on arbitrary domains, so any
 * origin may call it, but WITHOUT credentials: cookies are never sent or
 * honoured on these routes (plan §1.3-B). Per-key origin checks happen in
 * `resolvePublicTenant`.
 */
export const publicCors = cors({
  origin: true,
  credentials: false,
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "X-Portfolio-Key", "X-Request-Id"],
  exposedHeaders: ["X-Request-Id", "RateLimit", "RateLimit-Policy"],
  maxAge: 600,
});

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF protection for cookie-authenticated families. Browsers always send
 * `Origin` on cross-site state-changing requests, so unknown origins are
 * rejected. Not applied to /public (no cookies there).
 */
export const originGuard = (req: Request, _res: Response, next: NextFunction): void => {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !env.CORS_ORIGINS.includes(origin)) {
    return next(ApiError.forbidden("Request origin is not allowed."));
  }
  next();
};

/**
 * Short shared caching for public reads. `Vary` on the key header is
 * mandatory: without it a CDN could serve Tenant A's response to Tenant B
 * for the same URL (plan §1.3-A).
 */
export const publicCache =
  (maxAgeSeconds = 60) =>
  (req: Request, res: Response, next: NextFunction): void => {
    res.vary("X-Portfolio-Key");
    res.vary("Origin");
    const sessionBound = !!req.headers.authorization || !!req.cookies?.token;
    if (req.method === "GET" && !sessionBound) {
      res.set("Cache-Control", `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds * 5}`);
    } else {
      res.set("Cache-Control", "private, no-store");
    }
    next();
  };

/** Dashboard and auth responses must never be stored by shared caches. */
export const noStore = (_req: Request, res: Response, next: NextFunction): void => {
  res.set("Cache-Control", "private, no-store");
  next();
};

/** Marks requests arriving through legacy aliases (response shape + deprecation). */
export const legacyRoute = (_req: Request, res: Response, next: NextFunction): void => {
  res.locals.legacy = true;
  res.setHeader("Deprecation", "true");
  next();
};

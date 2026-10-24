import { type Request } from "express";
import rateLimit, { ipKeyGenerator, type Options } from "express-rate-limit";

import { env } from "@/config/env";

// In-memory store: limits are per process. Use a shared store (Redis/Mongo)
// before running more than one instance.
const limiter = (windowMinutes: number, limit: number, message: string, extra: Partial<Options> = {}) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.isTest,
    message: { success: false, code: "RATE_LIMITED", message },
    ...extra,
  });

const ipKey = (req: Request): string => ipKeyGenerator(req.ip ?? "unknown");

/** Baseline per IP for the whole API. */
export const apiLimiter = limiter(15, 300, "Too many requests. Please try again later.");

/** Login and password reset: brute-force protection. Successful logins don't count. */
export const authLimiter = limiter(15, 10, "Too many attempts. Please try again in 15 minutes.", {
  skipSuccessfulRequests: true,
});

/** Per publishable key across all IPs, so one key cannot exhaust the platform. */
export const publicKeyLimiter = limiter(1, 600, "Rate limit exceeded for this portfolio key.", {
  keyGenerator: (req) => `key:${req.tenantContext?.keyId ?? req.tenantContext?.tenantId ?? ipKey(req)}`,
});

/** Contact form: per tenant AND per IP. */
export const contactLimiter = limiter(60, 5, "You have sent too many messages. Please try again later.", {
  keyGenerator: (req) => `${req.tenantContext?.tenantId ?? "none"}:${ipKey(req)}`,
});

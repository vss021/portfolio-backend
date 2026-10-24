import { type Request } from "express";
import rateLimit, { ipKeyGenerator, type Options } from "express-rate-limit";

import { env } from "@/config/env";

// In-memory store: limits are per process. Use a shared store (Redis/Mongo)
// before running more than one instance.
// Production limits are strict; local development gets 20x headroom so
// manual testing (re-submitting forms, logging in repeatedly) is not blocked.
const LIMIT_SCALE = env.isProduction ? 1 : 20;

const limiter = (windowMinutes: number, limit: number, message: string, extra: Partial<Options> = {}) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: limit * LIMIT_SCALE,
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

/** Public booking form: per IP. Leads are reviewed by hand, so a handful per hour is plenty. */
export const bookingLimiter = limiter(
  60,
  5,
  "You have sent several booking requests in the last hour. Please try again later, or reply to our email if you already heard from us.",
);

/** Invitation links (view + accept): tokens are unguessable, this just stops hammering. */
export const invitationLimiter = limiter(15, 30, "Too many attempts. Please try again in a few minutes.");

/** Contact form: per tenant AND per IP. */
export const contactLimiter = limiter(60, 5, "You have sent too many messages. Please try again later.", {
  keyGenerator: (req) => `${req.tenantContext?.tenantId ?? "none"}:${ipKey(req)}`,
});

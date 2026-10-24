import { Request } from "express";
import rateLimit, { Options, ipKeyGenerator } from "express-rate-limit";
import { env } from "../config/env";

// NOTE: in-memory store: limits are per process. Switch to a shared store
// before running more than one instance (plan §1.3-I).
const build = (windowMinutes: number, limit: number, message: string, extra: Partial<Options> = {}) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.isTest,
    message: { success: false, message },
    ...extra,
  });

const ipKey = (req: Request) => ipKeyGenerator(req.ip ?? "unknown");

/** Baseline per IP for the whole API. */
export const apiLimiter = build(15, 300, "Too many requests. Please try again later.");

/** Login / password reset – brute-force protection. Successful logins don't count. */
export const authLimiter = build(15, 10, "Too many attempts. Please try again in 15 minutes.", {
  skipSuccessfulRequests: true,
});

/**
 * Per publishable key across all IPs, so one tenant's traffic (or a scraped
 * key) cannot exhaust the platform. Runs after `resolvePublicTenant`.
 */
export const publicKeyLimiter = build(1, 600, "Rate limit exceeded for this portfolio key.", {
  keyGenerator: (req) => `key:${req.tenantContext?.keyId ?? req.tenantContext?.tenantId ?? ipKey(req)}`,
});

/** Contact form: per IP *and* per tenant (spam protection, FR-073). */
export const messageLimiter = build(60, 5, "You have sent too many messages. Please try again later.", {
  keyGenerator: (req) => `${req.tenantContext?.tenantId ?? "none"}:${ipKey(req)}`,
});

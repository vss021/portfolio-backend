import dotenv from "dotenv";
import { z } from "zod";

// Tests control their environment explicitly and must not inherit a developer's .env.
if (process.env.NODE_ENV !== "test") dotenv.config();

/**
 * Single source of truth for configuration. The process refuses to boot with
 * an invalid environment instead of failing later on the first request.
 */
const envSchema = z.object({
  // Server
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  // Number of reverse proxies in front of the app (Render/Heroku/Nginx = 1).
  // Needed so rate limiting and secure cookies see the real client IP/protocol.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  LOG_LEVEL: z.enum(["error", "warn", "info", "http", "debug"]).optional(),

  // Database
  MONGO_URI: z.string().min(1, "MONGO_URI is required"),
  MONGO_DB_NAME: z.string().min(1).default("MERN_STACK_PERSONAL_PORTFOLIO"),

  // CORS origins
  PORTFOLIO_URL: z.url("PORTFOLIO_URL must be a valid URL"),
  DASHBOARD_URL: z.url("DASHBOARD_URL must be a valid URL"),

  // Cloudinary
  CLOUDINARY_CLOUD_NAME: z.string().min(1),
  CLOUDINARY_API_KEY: z.string().min(1),
  CLOUDINARY_API_SECRET: z.string().min(1),

  // Auth
  JWT_SECRET_KEY: z.string().min(32, "JWT_SECRET_KEY must be at least 32 characters"),
  JWT_EXPIRES: z.string().default("7d"),
  COOKIE_EXPIRE: z.coerce.number().positive().default(7), // days
  // "none" is required when the frontend and API live on different sites.
  COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).optional(),

  // Multi-tenancy transition: tenant served by legacy public routes when the
  // caller sends no X-Portfolio-Key (pre-F1 frontend). Remove after Phase F1.
  LEGACY_PUBLIC_TENANT_ID: z
    .string()
    .regex(/^[a-f0-9]{24}$/i, "LEGACY_PUBLIC_TENANT_ID must be a Mongo ObjectId")
    .optional(),

  // SMTP
  SMTP_HOST: z.string().default("smtp.gmail.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_MAIL: z.email("SMTP_MAIL must be a valid email"),
  SMTP_PASSWORD: z.string().min(1),
  /** Sender name and brand shown in every email. */
  MAIL_FROM_NAME: z.string().min(1).max(60).default("Portfolio Platform"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Logger depends on env, so plain console is intentional here.
  console.error("❌  Invalid environment variables:");
  console.error(z.flattenError(parsed.error).fieldErrors);
  process.exit(1);
}

const data = parsed.data;
const isProduction = data.NODE_ENV === "production";

export const env = {
  ...data,
  isProduction,
  isTest: data.NODE_ENV === "test",
  COOKIE_SAME_SITE: data.COOKIE_SAME_SITE ?? (isProduction ? "none" : "lax"),
  CORS_ORIGINS: [data.PORTFOLIO_URL, data.DASHBOARD_URL].map((u) => u.replace(/\/$/, "")),
} as const;

export type Env = typeof env;

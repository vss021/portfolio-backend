import winston from "winston";

import { env } from "@/config/env";

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

/** JSON.stringify that keeps Error messages and never throws (circular refs). */
const safeJson = (value: unknown): string => {
  try {
    return JSON.stringify(value, (_key, v: unknown) =>
      v instanceof Error ? { name: v.name, message: v.message } : v,
    );
  } catch {
    return "[unserialisable metadata]";
  }
};

const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack, ...meta }) => {
    // Show the structured context (e.g. { err }, { cause }) in development too, not only in JSON logs.
    const extra = Object.keys(meta).length ? ` ${safeJson(meta)}` : "";
    const base = `[${String(ts)}] ${level}: ${String(message)}${extra}`;
    return typeof stack === "string" ? `${base}\n${stack}` : base;
  }),
);

// Structured JSON in production so log aggregators can index fields.
const prodFormat = combine(timestamp(), errors({ stack: true }), json());

/** Application logger. Never log secrets, tokens, full keys or message bodies. */
export const logger = winston.createLogger({
  level: env.LOG_LEVEL ?? (env.isProduction ? "http" : "debug"),
  format: env.isProduction ? prodFormat : devFormat,
  silent: env.isTest,
  // Containers/PaaS collect stdout; log files are lost on redeploy.
  transports: [new winston.transports.Console()],
});

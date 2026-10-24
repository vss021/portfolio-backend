import winston from "winston";

import { env } from "@/config/env";

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack }) => {
    const base = `[${String(ts)}] ${level}: ${String(message)}`;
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

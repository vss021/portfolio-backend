import winston from "winston";
import { env } from "../config/env";

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
  errors({ stack: true }),
  printf(({ level, message, timestamp: ts, stack }) =>
    stack ? `[${ts}] ${level}: ${message}\n${stack}` : `[${ts}] ${level}: ${message}`
  )
);

// Structured JSON in production so log aggregators can index fields.
const prodFormat = combine(timestamp(), errors({ stack: true }), json());

export const logger = winston.createLogger({
  level: env.LOG_LEVEL ?? (env.isProduction ? "http" : "debug"),
  format: env.isProduction ? prodFormat : devFormat,
  silent: env.isTest,
  // Containers/PaaS collect stdout; writing log files there is lost on redeploy.
  transports: [new winston.transports.Console()],
});

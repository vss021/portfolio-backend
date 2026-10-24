import http from "http";
import { createApp } from "./app";
import { connectDB, disconnectDB } from "./config/db";
import { env } from "./config/env";
import { logger } from "./utils/logger";

const SHUTDOWN_TIMEOUT_MS = 10_000;

let server: http.Server | undefined;
let shuttingDown = false;

const shutdown = (reason: string, exitCode = 0): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.warn(`⚠️  ${reason} – shutting down gracefully...`);

  // Hard stop if connections refuse to drain.
  setTimeout(() => {
    logger.error("⏱️  Forced shutdown after timeout.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  const closeServer = server
    ? new Promise<void>((resolve) => server!.close(() => resolve()))
    : Promise.resolve();

  closeServer
    .then(() => disconnectDB())
    .then(() => {
      logger.info("✅  Shutdown complete.");
      process.exit(exitCode);
    })
    .catch((err) => {
      logger.error("Error during shutdown", { err });
      process.exit(1);
    });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection", { reason });
  shutdown("unhandledRejection", 1);
});
process.on("uncaughtException", (err) => {
  logger.error("Uncaught exception", { err, stack: err.stack });
  shutdown("uncaughtException", 1);
});

const start = async (): Promise<void> => {
  await connectDB();

  server = http.createServer(createApp());
  // Must exceed the load balancer's idle timeout to avoid sporadic 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      logger.error(`Port ${env.PORT} is already in use. Is another instance running?`);
    } else {
      logger.error("HTTP server error", { err });
    }
    shutdown("server error", 1);
  });

  server.listen(env.PORT, () => {
    logger.info(`🚀  Server running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`);
    logger.info(`❤️   Health: http://localhost:${env.PORT}/api/v1/health`);
  });
};

start().catch((err) => {
  logger.error("Failed to start server", { err, stack: err instanceof Error ? err.stack : undefined });
  process.exit(1);
});

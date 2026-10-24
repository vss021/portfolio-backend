import http from "http";

import { createApp } from "@/app";
import { connectDatabase, disconnectDatabase } from "@/config/database";
import { env } from "@/config/env";
import { logger } from "@/shared/infra/logger";

const SHUTDOWN_TIMEOUT_MS = 10_000;
// Must exceed the load balancer's idle timeout to avoid sporadic 502s.
const KEEP_ALIVE_TIMEOUT_MS = 65_000;

let server: http.Server | undefined;
let shuttingDown = false;

/** Stop accepting connections, drain in-flight requests, close the DB, exit. */
const shutdown = (reason: string, exitCode = 0): void => {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.warn(`${reason}: shutting down gracefully…`);

  setTimeout(() => {
    logger.error("Forced shutdown after timeout.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();

  const closeServer = new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  closeServer
    .then(disconnectDatabase)
    .then(() => {
      logger.info("Shutdown complete.");
      process.exit(exitCode);
    })
    .catch((err: unknown) => {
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
  await connectDatabase();

  server = http.createServer(createApp());
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = KEEP_ALIVE_TIMEOUT_MS + 1_000;

  server.on("error", (err: NodeJS.ErrnoException) => {
    logger.error(
      err.code === "EADDRINUSE"
        ? `Port ${env.PORT} is already in use. Is another instance running?`
        : "HTTP server error",
      { err },
    );
    shutdown("server error", 1);
  });

  server.listen(env.PORT, () => {
    logger.info(`Server running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`);
    logger.info(`Health: http://localhost:${env.PORT}/api/v1/health`);
  });
};

start().catch((err: unknown) => {
  logger.error("Failed to start server", { err, stack: err instanceof Error ? err.stack : undefined });
  process.exit(1);
});

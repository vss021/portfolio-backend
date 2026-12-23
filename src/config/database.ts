import mongoose from "mongoose";

import { env } from "@/config/env";
import { describeMongoUri, isLocalMongoUri } from "@/config/mongo-uri";
import { logger } from "@/shared/infra/logger";

// Drop filter keys that are not in the schema instead of querying on them.
// (NoSQL-operator injection is handled by the sanitize middleware + Zod.)
mongoose.set("strictQuery", true);

interface ConnectOptions {
  /** Dev servers build indexes on boot; production and ops scripts never do (migrations create them). */
  autoIndex?: boolean;
}

/**
 * A development server writes, builds indexes and runs experiments: pointed
 * at a hosted cluster, that is somebody's real data. Warn loudly (never
 * print credentials); refusing would break existing setups, so it is a warning.
 */
const warnIfDevelopingAgainstRemote = (): void => {
  if (env.isProduction || env.isTest || isLocalMongoUri(env.MONGO_URI)) return;
  const line = "=".repeat(78);
  logger.warn(
    [
      line,
      `DEVELOPMENT SERVER IS USING A REMOTE DATABASE: ${describeMongoUri(env.MONGO_URI)}/${env.MONGO_DB_NAME}`,
      "Every write, index build and test request from this process hits that database.",
      "If it holds production data, point MONGO_URI at a local MongoDB",
      "(e.g. mongodb://127.0.0.1:27017) or a separate development cluster.",
      line,
    ].join("\n"),
  );
};

export const connectDatabase = async ({
  autoIndex = !env.isProduction,
}: ConnectOptions = {}): Promise<void> => {
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  mongoose.connection.on("error", (err: unknown) => logger.error("MongoDB error", { err }));

  warnIfDevelopingAgainstRemote();

  const conn = await mongoose.connect(env.MONGO_URI, {
    dbName: env.MONGO_DB_NAME,
    autoIndex,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });
  logger.info(`MongoDB connected: ${conn.connection.host}/${env.MONGO_DB_NAME}`);
};

export const disconnectDatabase = async (): Promise<void> => {
  await mongoose.connection.close();
  logger.info("MongoDB connection closed.");
};

export const isDatabaseReady = (): boolean =>
  mongoose.connection.readyState === mongoose.ConnectionStates.connected;

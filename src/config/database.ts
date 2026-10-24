import mongoose from "mongoose";

import { env } from "@/config/env";
import { logger } from "@/shared/infra/logger";

// Drop filter keys that are not in the schema instead of querying on them.
// (NoSQL-operator injection is handled by the sanitize middleware + Zod.)
mongoose.set("strictQuery", true);

interface ConnectOptions {
  /** Dev servers build indexes on boot; production and ops scripts never do (migrations create them). */
  autoIndex?: boolean;
}

export const connectDatabase = async ({
  autoIndex = !env.isProduction,
}: ConnectOptions = {}): Promise<void> => {
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  mongoose.connection.on("error", (err: unknown) => logger.error("MongoDB error", { err }));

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

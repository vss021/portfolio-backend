import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../utils/logger";

// Drop filter keys that are not in the schema instead of querying on them.
// (NoSQL-operator injection is handled by the sanitize middleware + Zod.)
mongoose.set("strictQuery", true);

/**
 * `autoIndex`: dev servers build indexes on boot; production and ops scripts
 * never do (indexes are created explicitly by migrations).
 */
export const connectDB = async ({ autoIndex = !env.isProduction }: { autoIndex?: boolean } = {}): Promise<void> => {
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));
  mongoose.connection.on("error", (err) => logger.error("MongoDB error", { err }));

  const conn = await mongoose.connect(env.MONGO_URI, {
    dbName: env.MONGO_DB_NAME,
    autoIndex,
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
  });
  logger.info(`✅  MongoDB connected: ${conn.connection.host}`);
};

export const disconnectDB = async (): Promise<void> => {
  await mongoose.connection.close();
  logger.info("✅  MongoDB connection closed.");
};

export const isDBReady = (): boolean => mongoose.connection.readyState === 1;

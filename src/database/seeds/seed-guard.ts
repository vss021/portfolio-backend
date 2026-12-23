import { type CliArgs } from "@/cli/run-script";
import { env } from "@/config/env";
import { describeMongoUri, isLocalMongoUri } from "@/config/mongo-uri";

/**
 * Seeds write fixed accounts and can drop data, so they decide *before
 * connecting* whether the target database is safe to touch.
 */
export const assertDevSeedTarget = (args: CliArgs, uri = env.MONGO_URI): void => {
  if (env.isProduction) throw new Error("Refusing to seed: NODE_ENV is production.");
  if (isLocalMongoUri(uri)) return;

  const where = describeMongoUri(uri);
  if (args.wipe === true) {
    throw new Error(
      `Refusing --wipe on a remote database (${where}). --wipe only runs against a local MongoDB.`,
    );
  }
  if (args["allow-remote"] !== true) {
    throw new Error(
      `Refusing to seed a remote database (${where}): the dev seed creates demo accounts with a ` +
        "published password. Point MONGO_URI at a local MongoDB, or pass --allow-remote if this " +
        "really is a disposable development database.",
    );
  }
};

/** The production seed always needs an explicit --confirm, whatever NODE_ENV says. */
export const assertProductionSeedConfirmed = (args: CliArgs, uri = env.MONGO_URI): void => {
  if (args.confirm !== true) {
    throw new Error(
      `The production seed writes real accounts to ${describeMongoUri(uri)}/${env.MONGO_DB_NAME}. ` +
        "Back up the database, then re-run with --confirm.",
    );
  }
};

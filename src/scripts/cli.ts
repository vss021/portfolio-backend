import { connectDB, disconnectDB } from "../config/db";

/** Minimal `--flag value` / `--switch` parser for ops scripts. */
export const parseArgs = (argv = process.argv.slice(2)) => {
  const args: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      args[a.slice(2)] = next;
      i++;
    } else {
      args[a.slice(2)] = true;
    }
  }
  return args;
};

/** Connects, runs, disconnects and sets the exit code. */
export const runScript = (main: () => Promise<void>): void => {
  connectDB({ autoIndex: false })
    .then(main)
    .then(() => disconnectDB())
    .catch(async (err) => {
      console.error("❌ ", err instanceof Error ? err.message : err);
      await disconnectDB().catch(() => undefined);
      process.exitCode = 1;
    });
};

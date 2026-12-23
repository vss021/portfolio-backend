import { connectDatabase, disconnectDatabase } from "@/config/database";
import { registerAuditSubscriber } from "@/modules/audit";

export type CliArgs = Record<string, string | true>;

/** Minimal `--flag value` / `--switch` parser for ops scripts. */
export const parseArgs = (argv = process.argv.slice(2)): CliArgs => {
  const args: CliArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg?.startsWith("--")) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      args[arg.slice(2)] = next;
      i++;
    } else {
      args[arg.slice(2)] = true;
    }
  }
  return args;
};

/** String value of a flag, or undefined for missing / bare switches. */
export const stringArg = (args: CliArgs, name: string): string | undefined => {
  const value = args[name];
  return typeof value === "string" ? value : undefined;
};

/**
 * Runs `guard` (before any connection: refuse unsafe targets), connects
 * (without auto-indexing), registers event subscribers, runs `main`,
 * disconnects, and sets a non-zero exit code on failure.
 */
export const runScript = (
  main: (args: CliArgs) => Promise<void>,
  opts: { guard?: (args: CliArgs) => void } = {},
): void => {
  registerAuditSubscriber();
  const args = parseArgs();
  try {
    opts.guard?.(args);
  } catch (err) {
    console.error("❌ ", err instanceof Error ? err.message : err);
    process.exitCode = 1;
    return;
  }
  connectDatabase({ autoIndex: false })
    .then(() => main(args))
    .then(disconnectDatabase)
    .catch(async (err: unknown) => {
      console.error("❌ ", err instanceof Error ? err.message : err);
      await disconnectDatabase().catch(() => undefined);
      process.exitCode = 1;
    });
};

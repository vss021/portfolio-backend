/**
 * Where a MongoDB connection string points, without ever exposing its
 * credentials. Used to keep development tooling away from shared databases.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

/** Host names in the URI (credentials, ports, path and options removed). */
export const mongoHosts = (uri: string): string[] => {
  const withoutScheme = uri.replace(/^mongodb(\+srv)?:\/\//i, "");
  const authority = withoutScheme.split(/[/?]/)[0] ?? "";
  const hostList = authority.includes("@") ? authority.slice(authority.lastIndexOf("@") + 1) : authority;
  return hostList
    .split(",")
    .map((h) => (h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : (h.split(":")[0] ?? "")))
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
};

/**
 * True only for a plain `mongodb://` URI whose every host is this machine.
 * `mongodb+srv://` always resolves through DNS to a hosted cluster, so it is remote.
 */
export const isLocalMongoUri = (uri: string): boolean => {
  if (/^mongodb\+srv:\/\//i.test(uri)) return false;
  if (!/^mongodb:\/\//i.test(uri)) return false;
  const hosts = mongoHosts(uri);
  return hosts.length > 0 && hosts.every((h) => LOCAL_HOSTS.has(h));
};

/** Safe to print: the hosts only. */
export const describeMongoUri = (uri: string): string => mongoHosts(uri).join(",") || "(unknown host)";

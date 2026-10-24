/**
 * Publishable key operations (until the Super Admin console exists).
 *
 *   npm run cli:tenant-key -- --tenant <slug> --issue [--origins https://a.com,https://b.com]
 *   npm run cli:tenant-key -- --tenant <slug> --rotate --reason "leaked in repo"
 *   npm run cli:tenant-key -- --tenant <slug> --revoke --reason "client offboarded"
 *   npm run cli:tenant-key -- --tenant <slug> --list
 */
import { tenantKeyService, tenantService } from "@/modules/tenants";

import { runScript, stringArg } from "./run-script";

runScript(async (args) => {
  const slug = stringArg(args, "tenant");
  if (!slug) throw new Error("Pass --tenant <slug>.");
  const tenant = await tenantService.findIdBySlug(slug);
  if (!tenant) throw new Error(`No tenant with slug "${slug}".`);

  if (args.list) {
    console.table(await tenantKeyService.listMetadata(tenant.id));
    return;
  }

  const reason = stringArg(args, "reason");
  if (args.revoke) {
    if (!reason) throw new Error("--revoke requires --reason.");
    await tenantKeyService.revokeAll(tenant.id, { reason });
    console.log(`✅  All keys for "${tenant.name}" revoked.`);
    return;
  }

  const allowedOrigins = stringArg(args, "origins")
    ?.split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const { keyId, token } = args.rotate
    ? await tenantKeyService.rotate(tenant.id, { reason })
    : await tenantKeyService.issue(tenant.id, allowedOrigins ? { allowedOrigins } : {});

  console.log(
    `✅  Key ${keyId} for "${tenant.name}"${args.rotate ? " (previous keys stay valid for 24h)" : ""}`,
  );
  console.log(`🔑  ${token}   (shown ONCE)`);
});

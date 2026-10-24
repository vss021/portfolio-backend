/**
 * Publishable key operations until the Super Admin console exists (Phase 3).
 *
 *   npm run tenant:key -- --tenant <slug> --issue [--origins https://a.com,https://b.com]
 *   npm run tenant:key -- --tenant <slug> --rotate --reason "leaked in repo"
 *   npm run tenant:key -- --tenant <slug> --revoke --reason "client offboarded"
 *   npm run tenant:key -- --tenant <slug> --list
 */
import { Tenant } from "../modules/tenant/tenant.model";
import { tenantKeyService } from "../modules/tenantKey/tenantKey.service";
import { parseArgs, runScript } from "./cli";

const args = parseArgs();
const str = (k: string) => (typeof args[k] === "string" ? (args[k] as string) : undefined);

runScript(async () => {
  const slug = str("tenant");
  if (!slug) throw new Error("Pass --tenant <slug>.");
  const tenant = await Tenant.findOne({ slug }).select("_id name").lean().exec();
  if (!tenant) throw new Error(`No tenant with slug "${slug}".`);
  const tenantId = String(tenant._id);

  if (args.list) {
    console.table(await tenantKeyService.listMetadata(tenantId));
    return;
  }
  if (args.revoke) {
    const reason = str("reason");
    if (!reason) throw new Error("--revoke requires --reason.");
    await tenantKeyService.revokeAll(tenantId, { reason });
    console.log(`✅  All keys for "${tenant.name}" revoked.`);
    return;
  }

  const allowedOrigins = str("origins")?.split(",").map((o) => o.trim()).filter(Boolean);
  const { keyId, token } = args.rotate
    ? await tenantKeyService.rotate(tenantId, { reason: str("reason") })
    : await tenantKeyService.issue(tenantId, { allowedOrigins });

  console.log(`✅  Key ${keyId} for "${tenant.name}"${args.rotate ? " (previous keys valid for 24h)" : ""}`);
  console.log(`🔑  ${token}   (shown ONCE)`);
});

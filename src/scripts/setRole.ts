/**
 * Ops escape hatch: change a user's role.
 *   npm run user:role -- --email someone@example.com --role super_admin
 *   npm run user:role -- --email someone@example.com --role client_admin --tenant <slug>
 */
import { ROLES, ROLE_VALUES, Role } from "../constants/roles";
import { auditService } from "../modules/audit/audit.service";
import { Tenant } from "../modules/tenant/tenant.model";
import { User } from "../modules/user/user.model";
import { parseArgs, runScript } from "./cli";

const args = parseArgs();

runScript(async () => {
  const email = typeof args.email === "string" ? args.email.toLowerCase() : undefined;
  const role = args.role as Role;
  if (!email || !ROLE_VALUES.includes(role)) {
    throw new Error(`Usage: npm run user:role -- --email <email> --role <${ROLE_VALUES.join("|")}> [--tenant <slug>]`);
  }

  let tenantId: unknown;
  if (role === ROLES.CLIENT_ADMIN) {
    if (typeof args.tenant !== "string") throw new Error("client_admin requires --tenant <slug>.");
    const tenant = await Tenant.findOne({ slug: args.tenant }).select("_id").lean().exec();
    if (!tenant) throw new Error(`No tenant "${args.tenant}".`);
    tenantId = tenant._id;
  }

  const update = role === ROLES.CLIENT_ADMIN ? { $set: { role, tenantId } } : { $set: { role }, $unset: { tenantId: 1 } };
  const res = await User.updateOne({ email }, update, { runValidators: true }).exec();
  if (!res.matchedCount) throw new Error(`No user with email ${email}.`);
  await auditService.record({ action: "user.role_changed", targetType: "User", targetId: email, metadata: { role } });
  console.log(`✅  ${email} is now "${role}".`);
});

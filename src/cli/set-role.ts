/**
 * Ops escape hatch: change a user's role.
 *
 *   npm run cli:set-role -- --email someone@example.com --role super_admin
 *   npm run cli:set-role -- --email someone@example.com --role client_admin --tenant <slug>
 */
import { tenantService } from "@/modules/tenants";
import { userService } from "@/modules/users";
import { eventBus } from "@/shared/events";
import { type Role, ROLE_VALUES, ROLES } from "@/shared/rbac";

import { runScript, stringArg } from "./run-script";

const isRole = (value: string | undefined): value is Role => ROLE_VALUES.includes(value as Role);

runScript(async (args) => {
  const email = stringArg(args, "email")?.toLowerCase();
  const role = stringArg(args, "role");
  if (!email || !isRole(role)) {
    throw new Error(`Usage: --email <email> --role <${ROLE_VALUES.join("|")}> [--tenant <slug>]`);
  }

  let tenantId: string | undefined;
  if (role === ROLES.CLIENT_ADMIN) {
    const slug = stringArg(args, "tenant");
    if (!slug) throw new Error("client_admin requires --tenant <slug>.");
    tenantId = (await tenantService.findIdBySlug(slug))?.id;
    if (!tenantId) throw new Error(`No tenant "${slug}".`);
  }

  if (!(await userService.setRole(email, role, tenantId))) throw new Error(`No user with email ${email}.`);
  await eventBus.publish({
    type: "user.role_changed",
    target: { type: "User", id: email },
    metadata: { role },
  });
  console.log(`✅  ${email} is now "${role}".`);
});

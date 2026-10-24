/**
 * One-time creation of the platform Super Admin (there is no public registration).
 *
 *   npm run cli:super-admin -- --email ops@example.com --name "Platform Admin"
 *
 * Prints a strong random password ONCE. Refuses if a super admin exists
 * unless --additional is passed.
 */
import crypto from "crypto";

import { userService } from "@/modules/users";
import { eventBus } from "@/shared/events";
import { ROLES } from "@/shared/rbac";

import { runScript, stringArg } from "./run-script";

runScript(async (args) => {
  const email = stringArg(args, "email")?.trim().toLowerCase() ?? "";
  const fullName = stringArg(args, "name")?.trim() ?? "Platform Admin";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Pass a valid --email.");

  if ((await userService.exists({ role: ROLES.SUPER_ADMIN })) && args.additional !== true) {
    throw new Error("A super admin already exists. Pass --additional to create another.");
  }
  if (await userService.exists({ email })) {
    throw new Error(`${email} is already registered. Emails are global identities; use a different one.`);
  }

  // Satisfies the password policy (upper, lower, digit, ≥ 8 chars).
  const password = `Aa1-${crypto.randomBytes(18).toString("base64url")}`;
  const user = await userService.create({ email, fullName, password, role: ROLES.SUPER_ADMIN });
  await eventBus.publish({ type: "user.super_admin_bootstrapped", target: { type: "User", id: user._id } });

  console.log(`✅  Super admin created: ${email}`);
  console.log(`🔑  Temporary password (shown ONCE): ${password}`);
});

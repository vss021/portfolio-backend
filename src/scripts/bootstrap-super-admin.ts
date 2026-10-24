/**
 * One-time creation of the platform Super Admin (replaces public registration).
 *
 *   npm run bootstrap:super-admin -- --email ops@example.com --name "Platform Admin"
 *
 * A strong random password is printed ONCE; change it after first login.
 * Refuses to run if a super admin exists, unless --additional is passed.
 */
import crypto from "crypto";
import { ROLES } from "../constants/roles";
import { auditService } from "../modules/audit/audit.service";
import { User } from "../modules/user/user.model";
import { parseArgs, runScript } from "./cli";

const args = parseArgs();

runScript(async () => {
  const email = typeof args.email === "string" ? args.email.trim().toLowerCase() : "";
  const fullName = typeof args.name === "string" ? args.name.trim() : "Platform Admin";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Pass a valid --email.");

  if ((await User.countDocuments({ role: ROLES.SUPER_ADMIN })) > 0 && args.additional !== true) {
    throw new Error("A super admin already exists. Pass --additional to create another.");
  }
  if (await User.exists({ email })) {
    throw new Error(`${email} is already registered. Emails are global identities; use a different one.`);
  }

  // Meets the password policy: upper, lower, digit, ≥ 8.
  const password = `Aa1-${crypto.randomBytes(18).toString("base64url")}`;
  const user = await User.create({ email, fullName, password, role: ROLES.SUPER_ADMIN });
  await auditService.record({ action: "user.super_admin_bootstrapped", targetType: "User", targetId: String(user._id) });

  console.log(`✅  Super admin created: ${email}`);
  console.log(`🔑  Temporary password (shown ONCE): ${password}`);
});

/**
 * Migration 001: single-tenant → multi-tenant (plan §4).
 *
 *   npm run migrate:tenancy -- --dry-run
 *   npm run migrate:tenancy -- --owner-email you@example.com --tenant-name "Jane Doe" --tenant-slug jane
 *
 * Properties:
 *  - Idempotent: safe to re-run; each step only touches documents not yet migrated.
 *  - Non-destructive: legacy fields (User profile fields, Project.isPublished) are
 *    left in place so the previous build keeps working (rollback = redeploy).
 *  - Uses the native driver on purpose: tenant guards forbid cross-tenant
 *    queries through Mongoose, and a migration is the one legitimate exception.
 *
 * ⚠️  Take a backup (Atlas snapshot / mongodump) and verify the restore first.
 */
import mongoose, { Types } from "mongoose";
import { TENANT_STATUS } from "../constants/lifecycle";
import { ROLES } from "../constants/roles";
import { tenantKeyService } from "../modules/tenantKey/tenantKey.service";
import { slugify } from "../modules/project/project.service";
import { parseArgs, runScript } from "./cli";
// Register every model so their indexes are created below.
import "../modules/message/message.model";
import "../modules/portfolioProfile/portfolioProfile.model";
import "../modules/skill/skill.model";
import "../modules/softwareApplication/softwareApplication.model";
import "../modules/timeline/timeline.model";
import "../modules/audit/audit.model";
import "../modules/user/user.model";

const MIGRATION_ID = "001-tenancy";
const args = parseArgs();
const DRY = args["dry-run"] === true;

const log = (msg: string) => console.log(`${DRY ? "[dry-run] " : ""}${msg}`);

runScript(async () => {
  const db = mongoose.connection.db!;
  const col = (name: string) => db.collection(name);

  const done = await col("migrations").findOne({ _id: MIGRATION_ID as never });
  if (done) log(`ℹ️  ${MIGRATION_ID} was applied on ${done.appliedAt}. Re-checking for stragglers.`);

  // ── 1. Owner ────────────────────────────────────────────────────────────
  const users = await col("users").find({}).project({ email: 1, fullName: 1, role: 1, tenantId: 1 }).toArray();
  const ownerEmail = typeof args["owner-email"] === "string" ? args["owner-email"].toLowerCase() : undefined;
  const owner = ownerEmail
    ? users.find((u) => u.email === ownerEmail)
    : users.length === 1
      ? users[0]
      : users.find((u) => u.role !== ROLES.SUPER_ADMIN && !u.tenantId);
  if (!owner) throw new Error(`Cannot determine the portfolio owner (${users.length} users). Pass --owner-email.`);
  log(`Owner: ${owner.email} (role: ${owner.role ?? "none"})`);

  // ── 2. Tenant #1 ────────────────────────────────────────────────────────
  let tenantId: Types.ObjectId | undefined = owner.tenantId ?? done?.tenantId;
  if (!tenantId) {
    const name = (args["tenant-name"] as string) || owner.fullName || "Portfolio";
    const slug = (args["tenant-slug"] as string) || slugify(name);
    if (await col("tenants").findOne({ slug })) throw new Error(`Tenant slug "${slug}" already exists. Pass --tenant-slug.`);
    tenantId = new Types.ObjectId();
    log(`Create tenant "${name}" (slug: ${slug}, id: ${tenantId})`);
    if (!DRY) {
      const now = new Date();
      await col("tenants").insertOne({
        _id: tenantId,
        name,
        slug,
        status: TENANT_STATUS.ACTIVE,
        publicAccessEnabled: true,
        primaryAdminUserId: owner._id,
        onboardingStatus: "completed",
        activatedAt: now,
        settings: { contactFormEnabled: true },
        createdAt: now,
        updatedAt: now,
      });
    }
  } else {
    log(`Tenant exists: ${tenantId}`);
  }

  // ── 3. Content: tenantId + publishing status ───────────────────────────
  const unscoped = { tenantId: { $exists: false } };
  for (const name of ["projects", "skills", "timelines", "softwareapplications"]) {
    const n = await col(name).countDocuments(unscoped);
    log(`${name}: ${n} document(s) to assign`);
    if (DRY || !n) continue;
    // Pipeline update so `status` derives from legacy `isPublished`.
    await col(name).updateMany(unscoped, [
      {
        $set: {
          tenantId,
          status: { $cond: [{ $eq: ["$isPublished", false] }, "draft", "published"] },
          sortOrder: { $ifNull: ["$sortOrder", 0] },
          publishedAt: { $ifNull: ["$publishedAt", "$createdAt"] },
        },
      },
    ]);
  }
  const msgs = await col("messages").countDocuments(unscoped);
  log(`messages: ${msgs} document(s) to assign`);
  if (!DRY && msgs) await col("messages").updateMany(unscoped, { $set: { tenantId } });

  // ── 4. Project slugs (unique per tenant) ───────────────────────────────
  const noSlug = await col("projects")
    .find({ slug: { $exists: false } })
    .project({ title: 1, tenantId: 1 })
    .toArray();
  log(`projects: ${noSlug.length} slug(s) to backfill`);
  const taken = new Set(
    (await col("projects").find({ slug: { $exists: true } }).project({ slug: 1, tenantId: 1 }).toArray()).map(
      (p) => `${p.tenantId}:${p.slug}`
    )
  );
  for (const p of noSlug) {
    const tid = p.tenantId ?? tenantId;
    const base = slugify(String(p.title ?? "project"));
    let slug = base;
    for (let n = 2; taken.has(`${tid}:${slug}`); n++) slug = `${base}-${n}`;
    taken.add(`${tid}:${slug}`);
    log(`  "${p.title}" → ${slug}`);
    if (!DRY) await col("projects").updateOne({ _id: p._id }, { $set: { slug } });
  }

  // ── 5. Portfolio profile from the owner's legacy User fields ───────────
  const hasProfile = await col("portfolioprofiles").findOne({ tenantId });
  if (!hasProfile) {
    const u = (await col("users").findOne({ _id: owner._id }))!;
    log("Create PortfolioProfile from the owner's user document (user fields are kept)");
    if (!DRY) {
      const now = new Date();
      await col("portfolioprofiles").insertOne({
        tenantId,
        fullName: u.fullName,
        aboutMe: u.aboutMe,
        contactEmail: u.email,
        phone: u.phone,
        showContactDetails: false,
        avatar: u.avatar,
        resume: u.resume,
        portfolioURL: u.portfolioURL,
        githubURL: u.githubURL,
        instagramURL: u.instagramURL,
        twitterURL: u.twitterURL,
        linkedInURL: u.linkedInURL,
        facebookURL: u.facebookURL,
        seo: {},
        createdAt: now,
        updatedAt: now,
      });
    }
  } else {
    log("PortfolioProfile exists");
  }

  // ── 6. Owner → client_admin of tenant #1 ───────────────────────────────
  if (owner.role !== ROLES.CLIENT_ADMIN || !owner.tenantId) {
    log(`Owner role ${owner.role ?? "none"} → ${ROLES.CLIENT_ADMIN} (tenant ${tenantId})`);
    if (!DRY) {
      await col("users").updateOne(
        { _id: owner._id },
        { $set: { role: ROLES.CLIENT_ADMIN, tenantId, isActive: true, failedLoginAttempts: 0 } }
      );
    }
  }

  // ── 7. Publishable key ─────────────────────────────────────────────────
  const activeKey = await col("tenantkeys").findOne({ tenantId, status: "active" });
  if (!activeKey) {
    log("Issue publishable key");
    if (!DRY) {
      const { token } = await tenantKeyService.issue(String(tenantId));
      console.log("\n🔑  Publishable key (shown ONCE; put it in the frontend's VITE_PUBLIC_PORTFOLIO_KEY):");
      console.log(`    ${token}\n`);
    }
  } else {
    log(`Active publishable key exists (keyId ${activeKey.keyId})`);
  }

  if (DRY) {
    console.log("\nDry run complete: nothing was written. Re-run without --dry-run to apply.");
    return;
  }

  {
    await col("migrations").updateOne(
      { _id: MIGRATION_ID as never },
      { $setOnInsert: { appliedAt: new Date() }, $set: { tenantId, lastRunAt: new Date() } },
      { upsert: true }
    );
    // Create the new tenant-scoped indexes (autoIndex is off in production).
    // createIndexes() only adds; it never drops the legacy ones.
    await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
    console.log("✅  Indexes created.");
  }

  console.log(`\nSet in the backend .env until the frontend sends X-Portfolio-Key:\n    LEGACY_PUBLIC_TENANT_ID=${tenantId}`);
  console.log("Then create the platform Super Admin:  npm run bootstrap:super-admin -- --email <another email> --name <name>");
});

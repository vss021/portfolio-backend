/**
 * Migration 001: single-tenant → multi-tenant (see docs/data-flow.md → "Migration 001").
 *
 *   npm run db:migrate:tenancy -- --dry-run
 *   npm run db:migrate:tenancy -- --owner-email you@example.com --tenant-name "Jane Doe" --tenant-slug jane
 *
 * Properties:
 *  - Idempotent: safe to re-run; each step only touches documents not yet migrated.
 *  - Non-destructive: legacy fields (User profile fields, Project.isPublished) are
 *    kept, so the previous build still works (rollback = redeploy).
 *  - Uses the native driver on purpose: tenant guards forbid cross-tenant
 *    queries through Mongoose, and a migration is the legitimate exception.
 *
 * ⚠️  Take a backup (Atlas snapshot / mongodump) and verify the restore first.
 */
import "@/modules/audit"; // importing module indexes registers every model (for createIndexes)
import "@/modules/users";

import mongoose, { Types } from "mongoose";

import { type CliArgs, runScript, stringArg } from "@/cli/run-script";
import { slugify } from "@/modules/portfolio";
import { TENANT_STATUS, tenantKeyService } from "@/modules/tenants";
import { ROLES } from "@/shared/rbac";

// Native driver types (re-exported by mongoose; no direct mongodb dependency).
type Db = mongoose.mongo.Db;
type Document = mongoose.mongo.Document;
type Collection<T extends Document> = mongoose.mongo.Collection<T>;

const MIGRATION_ID = "001-tenancy";
const CONTENT_COLLECTIONS = ["projects", "skills", "timelines", "softwareapplications"] as const;

/** Shapes as they exist in the database BEFORE this migration (only the fields we read). */
interface LegacyUser extends Document {
  _id: Types.ObjectId;
  email: string;
  fullName?: string;
  role?: string;
  tenantId?: Types.ObjectId;
  aboutMe?: string;
  phone?: string;
  avatar?: { public_id: string; url: string };
  resume?: { public_id: string; url: string };
  portfolioURL?: string;
  githubURL?: string;
  instagramURL?: string;
  twitterURL?: string;
  linkedInURL?: string;
  facebookURL?: string;
}
interface LegacyProject extends Document {
  _id: Types.ObjectId;
  title?: string;
  slug?: string;
  tenantId?: Types.ObjectId;
}
interface MigrationRecord extends Document {
  _id: string;
  appliedAt: Date;
  lastRunAt: Date;
  tenantId: Types.ObjectId;
}

class Migration {
  readonly #dry: boolean;
  readonly #db: Db;

  constructor(
    db: Db,
    private readonly args: CliArgs,
  ) {
    this.#db = db;
    this.#dry = args["dry-run"] === true;
  }

  #col<T extends Document>(name: string): Collection<T> {
    return this.#db.collection<T>(name);
  }

  #log(message: string): void {
    console.log(`${this.#dry ? "[dry-run] " : ""}${message}`);
  }

  async run(): Promise<void> {
    const previous = await this.#col<MigrationRecord>("migrations").findOne({ _id: MIGRATION_ID });
    if (previous) {
      this.#log(`ℹ️  Applied on ${previous.appliedAt.toISOString()}; re-checking for stragglers.`);
    }

    const owner = await this.findOwner();
    const tenantId = await this.ensureTenant(owner, previous?.tenantId);
    await this.assignContent(tenantId);
    await this.backfillSlugs(tenantId);
    await this.ensureProfile(owner, tenantId);
    await this.promoteOwner(owner, tenantId);
    await this.ensureKey(tenantId);

    if (this.#dry) {
      console.log("\nDry run complete: nothing was written. Re-run without --dry-run to apply.");
      return;
    }

    await this.#col<MigrationRecord>("migrations").updateOne(
      { _id: MIGRATION_ID },
      { $setOnInsert: { appliedAt: new Date() }, $set: { tenantId, lastRunAt: new Date() } },
      { upsert: true },
    );
    // autoIndex is off for scripts; createIndexes() only adds, never drops.
    await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
    console.log("✅  Indexes created.");
    console.log(
      `\nUntil the frontend sends X-Portfolio-Key, set:  LEGACY_PUBLIC_TENANT_ID=${tenantId.toHexString()}`,
    );
    console.log(
      "Then create the Super Admin:  npm run cli:super-admin -- --email <another email> --name <name>",
    );
  }

  /** Step 1: the existing account that owns the portfolio. */
  private async findOwner(): Promise<LegacyUser> {
    const users = await this.#col<LegacyUser>("users")
      .find({}, { projection: { email: 1, fullName: 1, role: 1, tenantId: 1 } })
      .toArray();
    const email = stringArg(this.args, "owner-email")?.toLowerCase();
    const owner = email
      ? users.find((u) => u.email === email)
      : users.length === 1
        ? users[0]
        : users.find((u) => u.role !== ROLES.SUPER_ADMIN && !u.tenantId);
    if (!owner) {
      throw new Error(`Cannot determine the portfolio owner (${users.length} users). Pass --owner-email.`);
    }
    this.#log(`Owner: ${owner.email} (role: ${owner.role ?? "none"})`);
    return owner;
  }

  /** Step 2: tenant #1 (reused if a previous run created it). */
  private async ensureTenant(owner: LegacyUser, previous?: Types.ObjectId): Promise<Types.ObjectId> {
    const existing = owner.tenantId ?? previous;
    if (existing) {
      this.#log(`Tenant exists: ${existing.toHexString()}`);
      return existing;
    }

    const name = stringArg(this.args, "tenant-name") ?? owner.fullName ?? "Portfolio";
    const slug = stringArg(this.args, "tenant-slug") ?? slugify(name);
    if (await this.#col("tenants").findOne({ slug })) {
      throw new Error(`Tenant slug "${slug}" already exists. Pass --tenant-slug.`);
    }
    const tenantId = new Types.ObjectId();
    this.#log(`Create tenant "${name}" (slug: ${slug}, id: ${tenantId.toHexString()})`);
    if (!this.#dry) {
      const now = new Date();
      await this.#col("tenants").insertOne({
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
    return tenantId;
  }

  /** Step 3: tenantId + publishing fields on every unscoped document. */
  private async assignContent(tenantId: Types.ObjectId): Promise<void> {
    const unscoped = { tenantId: { $exists: false } };
    for (const name of CONTENT_COLLECTIONS) {
      const count = await this.#col(name).countDocuments(unscoped);
      this.#log(`${name}: ${count} document(s) to assign`);
      if (this.#dry || !count) continue;
      // Pipeline update so `status` derives from the legacy `isPublished`.
      await this.#col(name).updateMany(unscoped, [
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
    const messages = await this.#col("messages").countDocuments(unscoped);
    this.#log(`messages: ${messages} document(s) to assign`);
    if (!this.#dry && messages) await this.#col("messages").updateMany(unscoped, { $set: { tenantId } });
  }

  /** Step 4: slugs, unique per tenant. */
  private async backfillSlugs(tenantId: Types.ObjectId): Promise<void> {
    const projects = this.#col<LegacyProject>("projects");
    const missing = await projects.find({ slug: { $exists: false } }).toArray();
    this.#log(`projects: ${missing.length} slug(s) to backfill`);

    const key = (tid: Types.ObjectId, slug: string) => `${tid.toHexString()}:${slug}`;
    const taken = new Set(
      (await projects.find({ slug: { $exists: true } }).toArray()).map((p) =>
        key(p.tenantId ?? tenantId, p.slug ?? ""),
      ),
    );
    for (const project of missing) {
      const tid = project.tenantId ?? tenantId;
      const base = slugify(project.title ?? "project");
      let slug = base;
      for (let n = 2; taken.has(key(tid, slug)); n++) slug = `${base}-${n}`;
      taken.add(key(tid, slug));
      this.#log(`  "${project.title ?? ""}" → ${slug}`);
      if (!this.#dry) await projects.updateOne({ _id: project._id }, { $set: { slug } });
    }
  }

  /** Step 5: copy the profile out of the owner's legacy user document (user fields are kept). */
  private async ensureProfile(owner: LegacyUser, tenantId: Types.ObjectId): Promise<void> {
    if (await this.#col("portfolioprofiles").findOne({ tenantId })) {
      this.#log("PortfolioProfile exists");
      return;
    }
    this.#log("Create PortfolioProfile from the owner's user document");
    if (this.#dry) return;

    const user = await this.#col<LegacyUser>("users").findOne({ _id: owner._id });
    if (!user) throw new Error("Owner disappeared during migration.");
    const now = new Date();
    await this.#col("portfolioprofiles").insertOne({
      tenantId,
      fullName: user.fullName ?? "Portfolio Owner",
      aboutMe: user.aboutMe,
      contactEmail: user.email,
      phone: user.phone,
      showContactDetails: false,
      avatar: user.avatar,
      resume: user.resume,
      portfolioURL: user.portfolioURL,
      githubURL: user.githubURL,
      instagramURL: user.instagramURL,
      twitterURL: user.twitterURL,
      linkedInURL: user.linkedInURL,
      facebookURL: user.facebookURL,
      seo: {},
      createdAt: now,
      updatedAt: now,
    });
  }

  /** Step 6: the owner becomes client_admin of tenant #1. */
  private async promoteOwner(owner: LegacyUser, tenantId: Types.ObjectId): Promise<void> {
    if (owner.role === ROLES.CLIENT_ADMIN && owner.tenantId) return;
    this.#log(`Owner role ${owner.role ?? "none"} → ${ROLES.CLIENT_ADMIN}`);
    if (this.#dry) return;
    await this.#col("users").updateOne(
      { _id: owner._id },
      { $set: { role: ROLES.CLIENT_ADMIN, tenantId, isActive: true, failedLoginAttempts: 0 } },
    );
  }

  /** Step 7: the tenant's first publishable key (printed once). */
  private async ensureKey(tenantId: Types.ObjectId): Promise<void> {
    if (await tenantKeyService.hasActiveKey(tenantId.toHexString())) {
      this.#log("Active publishable key exists");
      return;
    }
    this.#log("Issue publishable key");
    if (this.#dry) return;
    const { token } = await tenantKeyService.issue(tenantId.toHexString());
    console.log("\n🔑  Publishable key (shown ONCE; the frontend's VITE_PUBLIC_PORTFOLIO_KEY):");
    console.log(`    ${token}\n`);
  }
}

runScript(async (args) => {
  const { db } = mongoose.connection;
  if (!db) throw new Error("Database connection is not open.");
  await new Migration(db, args).run();
});

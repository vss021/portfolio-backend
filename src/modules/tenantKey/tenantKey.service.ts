import crypto from "crypto";
import { Types } from "mongoose";
import { auditService } from "../audit/audit.service";
import { logger } from "../../utils/logger";
import { ITenantKey, TenantKey } from "./tenantKey.model";

/** Token format: `pk_<16 hex keyId>_<48 hex secret>` – keyId is the lookup handle. */
const TOKEN_PATTERN = /^pk_([a-f0-9]{16})_([a-f0-9]{48})$/;
const CACHE_TTL_MS = 30_000; // bounds how long a revocation can take on other instances
const LAST_USED_THROTTLE_MS = 5 * 60_000;
export const ROTATION_GRACE_MS = 24 * 60 * 60_000;

export interface VerifiedKey {
  keyId: string;
  tenantId: string;
  allowedOrigins: string[];
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

// Small positive/negative cache so public traffic does not hit Mongo on every request.
const cache = new Map<string, { value: VerifiedKey | null; expires: number }>();
const lastUsedWrites = new Map<string, number>();

const isUsable = (k: Pick<ITenantKey, "status" | "expiresAt">) =>
  k.status === "active" || (k.status === "rotated" && !!k.expiresAt && k.expiresAt.getTime() > Date.now());

/** Never log full tokens (FR-082); the keyId prefix is enough to correlate. */
export const redactKey = (token: string) => (TOKEN_PATTERN.exec(token)?.[1] ?? "invalid") + "…";

export const tenantKeyService = {
  generate(): { keyId: string; token: string; keyHash: string } {
    const keyId = crypto.randomBytes(8).toString("hex");
    const token = `pk_${keyId}_${crypto.randomBytes(24).toString("hex")}`;
    return { keyId, token, keyHash: sha256(token) };
  },

  /** Issues a new active key and returns the plaintext token ONCE. */
  async issue(
    tenantId: string,
    opts: { createdBy?: string; allowedOrigins?: string[]; requestId?: string } = {}
  ): Promise<{ keyId: string; token: string }> {
    const { keyId, token, keyHash } = this.generate();
    await TenantKey.create({
      keyId,
      tenantId: new Types.ObjectId(tenantId),
      keyHash,
      allowedOrigins: opts.allowedOrigins ?? [],
      ...(opts.createdBy && { createdBy: new Types.ObjectId(opts.createdBy) }),
    });
    await auditService.record({
      action: "tenant_key.issued",
      actorType: opts.createdBy ? "user" : "system",
      actorUserId: opts.createdBy,
      tenantId,
      targetType: "TenantKey",
      targetId: keyId,
      requestId: opts.requestId,
    });
    return { keyId, token };
  },

  /** Rotates: old active keys keep working for a grace window, then expire. */
  async rotate(tenantId: string, opts: { actorUserId?: string; reason?: string; requestId?: string } = {}) {
    const now = new Date();
    await TenantKey.updateMany(
      { tenantId: new Types.ObjectId(tenantId), status: "active" },
      { $set: { status: "rotated", rotatedAt: now, expiresAt: new Date(now.getTime() + ROTATION_GRACE_MS) } }
    ).exec();
    this.clearCache();
    const issued = await this.issue(tenantId, { createdBy: opts.actorUserId, requestId: opts.requestId });
    await auditService.record({
      action: "tenant_key.rotated",
      actorType: opts.actorUserId ? "user" : "system",
      actorUserId: opts.actorUserId,
      tenantId,
      targetType: "TenantKey",
      targetId: issued.keyId,
      reason: opts.reason,
      requestId: opts.requestId,
    });
    return issued;
  },

  async revokeAll(tenantId: string, opts: { actorUserId?: string; reason: string; requestId?: string }) {
    const res = await TenantKey.updateMany(
      { tenantId: new Types.ObjectId(tenantId), status: { $ne: "revoked" } },
      {
        $set: {
          status: "revoked",
          revokedAt: new Date(),
          revocationReason: opts.reason,
          ...(opts.actorUserId && { revokedBy: new Types.ObjectId(opts.actorUserId) }),
        },
      }
    ).exec();
    this.clearCache();
    await auditService.record({
      action: "tenant_key.revoked",
      actorType: opts.actorUserId ? "user" : "system",
      actorUserId: opts.actorUserId,
      tenantId,
      targetType: "TenantKey",
      reason: opts.reason,
      requestId: opts.requestId,
      metadata: { count: res.modifiedCount },
    });
  },

  /** Returns key metadata for display; never the hash or the token. */
  listMetadata(tenantId: string) {
    return TenantKey.find({ tenantId: new Types.ObjectId(tenantId) })
      .select("keyId status allowedOrigins createdAt lastUsedAt rotatedAt expiresAt revokedAt")
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  },

  /** Verifies a presented token. Constant-time hash comparison. */
  async verify(token: string): Promise<VerifiedKey | null> {
    const match = TOKEN_PATTERN.exec(token);
    if (!match) return null;
    const keyId = match[1]!;

    const cached = cache.get(token);
    if (cached && cached.expires > Date.now()) return cached.value;

    const key = await TenantKey.findOne({ keyId }).select("+keyHash tenantId status expiresAt allowedOrigins").lean().exec();
    let value: VerifiedKey | null = null;
    if (key && isUsable(key)) {
      const a = Buffer.from(key.keyHash, "hex");
      const b = Buffer.from(sha256(token), "hex");
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        value = { keyId, tenantId: String(key.tenantId), allowedOrigins: key.allowedOrigins ?? [] };
      }
    }
    cache.set(token, { value, expires: Date.now() + CACHE_TTL_MS });
    if (cache.size > 10_000) cache.clear(); // crude bound against key-spraying

    if (value) this.touch(keyId);
    return value;
  },

  /** Throttled, fire-and-forget `lastUsedAt` update. */
  touch(keyId: string): void {
    const last = lastUsedWrites.get(keyId) ?? 0;
    if (Date.now() - last < LAST_USED_THROTTLE_MS) return;
    lastUsedWrites.set(keyId, Date.now());
    TenantKey.updateOne({ keyId }, { $set: { lastUsedAt: new Date() } })
      .exec()
      .catch((err) => logger.warn("Failed to update key lastUsedAt", { err, keyId }));
  },

  clearCache(): void {
    cache.clear();
  },
};

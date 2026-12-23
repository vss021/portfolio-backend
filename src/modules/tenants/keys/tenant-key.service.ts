import crypto from "crypto";
import { Types } from "mongoose";

import { type Actor, eventBus } from "@/shared/events";
import { logger } from "@/shared/infra/logger";

import { type ITenantKey, TenantKey } from "./tenant-key.model";

/** `pk_<16 hex keyId>_<48 hex secret>`: the keyId is the lookup handle. */
const TOKEN_PATTERN = /^pk_([a-f0-9]{16})_([a-f0-9]{48})$/;
const CACHE_TTL_MS = 30_000; // bounds how long a revocation takes on other instances
const CACHE_MAX_ENTRIES = 10_000;
const LAST_USED_THROTTLE_MS = 5 * 60_000;
export const ROTATION_GRACE_MS = 24 * 60 * 60_000;
/** Key history shown in dashboards: the active key plus recent ones. */
export const KEY_HISTORY_LIMIT = 20;

export interface VerifiedKey {
  keyId: string;
  tenantId: string;
  allowedOrigins: string[];
}

const sha256 = (s: string): string => crypto.createHash("sha256").update(s).digest("hex");

const isUsable = (k: Pick<ITenantKey, "status" | "expiresAt">): boolean =>
  k.status === "active" || (k.status === "rotated" && !!k.expiresAt && k.expiresAt.getTime() > Date.now());

// Small positive/negative cache so public traffic does not hit Mongo per request.
const cache = new Map<string, { value: VerifiedKey | null; expires: number }>();
const lastUsedWrites = new Map<string, number>();

const generate = () => {
  const keyId = crypto.randomBytes(8).toString("hex");
  const token = `pk_${keyId}_${crypto.randomBytes(24).toString("hex")}`;
  return { keyId, token, keyHash: sha256(token) };
};

const keyEvent = (
  type: string,
  tenantId: string,
  actor: Actor,
  extra: { keyId?: string; reason?: string | undefined } = {},
) =>
  eventBus.publish({
    type,
    actor,
    actorType: actor.userId ? "user" : "system",
    tenantId,
    target: { type: "TenantKey", id: extra.keyId },
    reason: extra.reason,
  });

/** Throttled, fire-and-forget `lastUsedAt` update. */
const touch = (keyId: string): void => {
  const last = lastUsedWrites.get(keyId) ?? 0;
  if (Date.now() - last < LAST_USED_THROTTLE_MS) return;
  lastUsedWrites.set(keyId, Date.now());
  TenantKey.updateOne({ keyId }, { $set: { lastUsedAt: new Date() } })
    .exec()
    .catch((err: unknown) => logger.warn("Failed to update key lastUsedAt", { err, keyId }));
};

export const tenantKeyService = {
  /** Issues a new active key and returns the plaintext token ONCE. */
  async issue(
    tenantId: string,
    opts: { actor?: Actor; allowedOrigins?: string[] } = {},
  ): Promise<{ keyId: string; token: string }> {
    const actor = opts.actor ?? {};
    const { keyId, token, keyHash } = generate();
    await TenantKey.create({
      keyId,
      tenantId: new Types.ObjectId(tenantId),
      keyHash,
      allowedOrigins: opts.allowedOrigins ?? [],
      ...(actor.userId && { createdBy: new Types.ObjectId(actor.userId) }),
    });
    await keyEvent("tenant_key.issued", tenantId, actor, { keyId });
    return { keyId, token };
  },

  /**
   * Old active keys keep working for a grace window, then expire. The new key
   * inherits the allowed origins of the key(s) it replaces: rotating must
   * never silently widen access to "any site".
   */
  async rotate(tenantId: string, opts: { actor?: Actor; reason?: string | undefined } = {}) {
    const now = new Date();
    const tenantObjectId = new Types.ObjectId(tenantId);
    const current = await TenantKey.find({ tenantId: tenantObjectId, status: "active" })
      .select("allowedOrigins")
      .lean()
      .exec();
    const allowedOrigins = [...new Set(current.flatMap((k) => k.allowedOrigins ?? []))];
    await TenantKey.updateMany(
      { tenantId: tenantObjectId, status: "active" },
      { $set: { status: "rotated", rotatedAt: now, expiresAt: new Date(now.getTime() + ROTATION_GRACE_MS) } },
    ).exec();
    tenantKeyService.clearCache();
    const issued = await tenantKeyService.issue(tenantId, {
      ...(opts.actor && { actor: opts.actor }),
      allowedOrigins,
    });
    await keyEvent("tenant_key.rotated", tenantId, opts.actor ?? {}, {
      keyId: issued.keyId,
      reason: opts.reason,
    });
    return issued;
  },

  /** Sets which browser origins may use a (non-revoked) key of this tenant. */
  async updateOrigins(
    tenantId: string,
    keyId: string,
    allowedOrigins: string[],
    opts: { actor?: Actor } = {},
  ) {
    const key = await TenantKey.findOneAndUpdate(
      { tenantId: new Types.ObjectId(tenantId), keyId, status: { $ne: "revoked" } },
      { $set: { allowedOrigins } },
      { new: true },
    )
      .select("keyId status allowedOrigins createdAt lastUsedAt rotatedAt expiresAt revokedAt")
      .lean()
      .exec();
    if (!key) return null;
    tenantKeyService.clearCache();
    await keyEvent("tenant_key.origins_updated", tenantId, opts.actor ?? {}, { keyId });
    return key;
  },

  /**
   * Ends a rotated key's grace window now (e.g. the old key leaked). The
   * active key cannot be revoked here: the site would be left with no key.
   */
  async revokeRotated(
    tenantId: string,
    keyId: string,
    opts: { actor?: Actor; reason?: string | undefined } = {},
  ) {
    const actor = opts.actor ?? {};
    const result = await TenantKey.updateOne(
      { tenantId: new Types.ObjectId(tenantId), keyId, status: "rotated" },
      {
        $set: {
          status: "revoked",
          revokedAt: new Date(),
          revocationReason: opts.reason ?? "Revoked by the workspace admin.",
          ...(actor.userId && { revokedBy: new Types.ObjectId(actor.userId) }),
        },
      },
    ).exec();
    if (result.modifiedCount === 0) return false;
    tenantKeyService.clearCache();
    await keyEvent("tenant_key.revoked", tenantId, actor, { keyId, reason: opts.reason });
    return true;
  },

  async revokeAll(tenantId: string, opts: { actor?: Actor; reason: string }): Promise<void> {
    const actor = opts.actor ?? {};
    await TenantKey.updateMany(
      { tenantId: new Types.ObjectId(tenantId), status: { $ne: "revoked" } },
      {
        $set: {
          status: "revoked",
          revokedAt: new Date(),
          revocationReason: opts.reason,
          ...(actor.userId && { revokedBy: new Types.ObjectId(actor.userId) }),
        },
      },
    ).exec();
    tenantKeyService.clearCache();
    await keyEvent("tenant_key.revoked", tenantId, actor, { reason: opts.reason });
  },

  /** Metadata for display (newest first, bounded), never the hash or the token. */
  listMetadata(tenantId: string, limit = KEY_HISTORY_LIMIT) {
    return TenantKey.find({ tenantId: new Types.ObjectId(tenantId) })
      .select("keyId status allowedOrigins createdAt lastUsedAt rotatedAt expiresAt revokedAt")
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .lean()
      .exec();
  },

  hasActiveKey(tenantId: string): Promise<boolean> {
    return TenantKey.exists({ tenantId: new Types.ObjectId(tenantId), status: "active" })
      .exec()
      .then((r) => r !== null);
  },

  /** Verifies a presented token using a constant-time hash comparison. */
  async verify(token: string): Promise<VerifiedKey | null> {
    const keyId = TOKEN_PATTERN.exec(token)?.[1];
    if (!keyId) return null;

    const cached = cache.get(token);
    if (cached && cached.expires > Date.now()) return cached.value;

    const key = await TenantKey.findOne({ keyId })
      .select("+keyHash tenantId status expiresAt allowedOrigins")
      .lean()
      .exec();

    let value: VerifiedKey | null = null;
    if (key && isUsable(key)) {
      const stored = Buffer.from(key.keyHash, "hex");
      const presented = Buffer.from(sha256(token), "hex");
      if (stored.length === presented.length && crypto.timingSafeEqual(stored, presented)) {
        value = { keyId, tenantId: String(key.tenantId), allowedOrigins: key.allowedOrigins };
      }
    }

    if (cache.size >= CACHE_MAX_ENTRIES) cache.clear(); // crude bound against key spraying
    cache.set(token, { value, expires: Date.now() + CACHE_TTL_MS });
    if (value) touch(keyId);
    return value;
  },

  clearCache(): void {
    cache.clear();
  },
};

import { randomUUID } from "crypto";

import { AuthSession } from "./session.model";

/** Writes `lastSeenAt` at most this often, so authenticated reads stay read-only. */
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

export interface SessionMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

/** Server-side session registry backing the stateless JWT. */
export const sessionService = {
  newJti(): string {
    return randomUUID();
  },

  async create(userId: string, jti: string, expiresAt: Date, meta: SessionMeta = {}): Promise<void> {
    const now = new Date();
    await AuthSession.create({
      userId,
      jti,
      lastSeenAt: now,
      expiresAt,
      ...(meta.ip && { ip: meta.ip }),
      ...(meta.userAgent && { userAgent: meta.userAgent }),
    });
  },

  /** True when the session exists for this user, is not revoked and not expired. */
  async isActive(jti: string, userId: string): Promise<boolean> {
    const session = await AuthSession.findOne({ jti })
      .select("userId expiresAt revokedAt lastSeenAt")
      .lean()
      .exec();
    if (!session || session.revokedAt || String(session.userId) !== userId) return false;
    const now = Date.now();
    if (session.expiresAt.getTime() <= now) return false;
    if (now - session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
      await AuthSession.updateOne({ jti }, { $set: { lastSeenAt: new Date(now) } }).exec();
    }
    return true;
  },

  async revoke(jti: string): Promise<boolean> {
    const res = await AuthSession.updateOne(
      { jti, revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() } },
    ).exec();
    return res.modifiedCount > 0;
  },

  /** Revokes every live session of the user, optionally keeping one. Returns how many were revoked. */
  async revokeAll(userId: string, opts: { exceptJti?: string | undefined } = {}): Promise<number> {
    const res = await AuthSession.updateMany(
      {
        userId,
        revokedAt: { $exists: false },
        expiresAt: { $gt: new Date() },
        ...(opts.exceptJti && { jti: { $ne: opts.exceptJti } }),
      },
      { $set: { revokedAt: new Date() } },
    ).exec();
    return res.modifiedCount;
  },
};

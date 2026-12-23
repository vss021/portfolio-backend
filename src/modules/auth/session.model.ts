import mongoose, { Schema, type Types } from "mongoose";

/**
 * One signed-in device/browser. The session JWT carries its `jti`; a session
 * is valid only while this record exists, is unrevoked and unexpired, so
 * logout and "sign out everywhere" take effect immediately, server-side.
 */
export interface IAuthSession {
  userId: Types.ObjectId;
  jti: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  userAgent?: string;
  ip?: string;
  revokedAt?: Date;
}

const authSessionSchema = new Schema<IAuthSession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    jti: { type: String, required: true, unique: true, maxlength: 64 },
    lastSeenAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    userAgent: { type: String, maxlength: 300 },
    ip: { type: String, maxlength: 64 },
    revokedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, collection: "sessions" },
);

// MongoDB removes a session once its token can no longer be used anyway.
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthSession = mongoose.model<IAuthSession>("AuthSession", authSessionSchema);

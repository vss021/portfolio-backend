import mongoose, { Schema, Types } from "mongoose";
import { baseSchemaPlugin } from "../../core/schemaPlugins";

export const KEY_STATUS = ["active", "rotated", "revoked"] as const;
export type KeyStatus = (typeof KEY_STATUS)[number];

/**
 * Publishable (NON-secret) tenant key for public portfolio reads.
 * Only a SHA-256 hash of the full token is stored; the token is shown once.
 * This is a platform-scoped collection (looked up by keyId before any tenant
 * is known), so it uses BaseRepository, not TenantRepository.
 */
export interface ITenantKey {
  keyId: string;
  tenantId: Types.ObjectId;
  keyHash: string;
  type: "publishable";
  status: KeyStatus;
  allowedOrigins: string[];
  createdBy?: Types.ObjectId;
  lastUsedAt?: Date;
  rotatedAt?: Date;
  /** For rotated keys: end of the overlap window during which they still work. */
  expiresAt?: Date;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  revocationReason?: string;
}

const tenantKeySchema = new Schema<ITenantKey>(
  {
    keyId: { type: String, required: true, unique: true },
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant", required: true },
    keyHash: { type: String, required: true, select: false },
    type: { type: String, enum: ["publishable"], default: "publishable" },
    status: { type: String, enum: KEY_STATUS, default: "active" },
    allowedOrigins: { type: [String], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    lastUsedAt: Date,
    rotatedAt: Date,
    expiresAt: Date,
    revokedAt: Date,
    revokedBy: { type: Schema.Types.ObjectId, ref: "User" },
    revocationReason: { type: String, maxlength: 500 },
  },
  { timestamps: true }
);

tenantKeySchema.index({ tenantId: 1, status: 1 });

baseSchemaPlugin(tenantKeySchema, ["keyHash"]);

export const TenantKey = mongoose.model<ITenantKey>("TenantKey", tenantKeySchema);

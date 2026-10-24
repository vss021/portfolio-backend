import mongoose, { Schema, type Types } from "mongoose";

export type ActorType = "user" | "system" | "api_key";

export interface IAuditEvent {
  actorUserId?: Types.ObjectId;
  actorType: ActorType;
  action: string;
  targetType?: string;
  targetId?: string;
  tenantId?: Types.ObjectId;
  requestId?: string;
  outcome: "success" | "failure";
  reason?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
}

const auditEventSchema = new Schema<IAuditEvent>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: "User" },
    actorType: { type: String, enum: ["user", "system", "api_key"], required: true },
    action: { type: String, required: true, maxlength: 100 },
    targetType: { type: String, maxlength: 50 },
    targetId: { type: String, maxlength: 100 },
    tenantId: { type: Schema.Types.ObjectId, ref: "Tenant" },
    requestId: { type: String, maxlength: 64 },
    outcome: { type: String, enum: ["success", "failure"], default: "success" },
    reason: { type: String, maxlength: 500 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

auditEventSchema.index({ tenantId: 1, createdAt: -1 });
auditEventSchema.index({ action: 1, createdAt: -1 });
auditEventSchema.index({ actorUserId: 1, createdAt: -1 });

// Append-only: application code can never edit or delete audit history.
const forbid = function () {
  throw new Error("Audit events are append-only.");
};
for (const op of [
  "updateOne",
  "updateMany",
  "findOneAndUpdate",
  "replaceOne",
  "deleteOne",
  "deleteMany",
  "findOneAndDelete",
] as const) {
  auditEventSchema.pre(op, forbid);
}

export const AuditEvent = mongoose.model<IAuditEvent>("AuditEvent", auditEventSchema);

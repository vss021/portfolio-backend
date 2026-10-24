import mongoose, { Schema, type Types } from "mongoose";

import { serializationPlugin } from "@/shared/database";
import { tenantScopedPlugin } from "@/shared/tenancy";

/** A visitor's contact-form submission to ONE tenant's portfolio. */
export interface IMessage {
  tenantId: Types.ObjectId;
  senderName: string;
  senderEmail?: string;
  subject: string;
  message: string;
  isRead: boolean;
}

const messageSchema = new Schema<IMessage>(
  {
    senderName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    senderEmail: { type: String, trim: true, lowercase: true, maxlength: 254 },
    subject: { type: String, required: true, trim: true, minlength: 2, maxlength: 200 },
    message: { type: String, required: true, trim: true, minlength: 2, maxlength: 5000 },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true },
);

messageSchema.plugin(tenantScopedPlugin);
messageSchema.index({ tenantId: 1, isRead: 1, createdAt: -1 }); // inbox, unread filter
messageSchema.index({ tenantId: 1, createdAt: -1 });
serializationPlugin(messageSchema);

export const Message = mongoose.model<IMessage>("Message", messageSchema);

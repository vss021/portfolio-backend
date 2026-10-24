import mongoose, { Schema, Types } from "mongoose";
import { baseSchemaPlugin } from "../../core/schemaPlugins";
import { tenantScopedPlugin } from "../../core/tenancy";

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
  { timestamps: true }
);

messageSchema.plugin(tenantScopedPlugin);
// Inbox: tenant → unread filter → newest first.
messageSchema.index({ tenantId: 1, isRead: 1, createdAt: -1 });
messageSchema.index({ tenantId: 1, createdAt: -1 });
baseSchemaPlugin(messageSchema);

export const Message = mongoose.model<IMessage>("Message", messageSchema);

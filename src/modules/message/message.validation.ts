import { z } from "zod";
import { formBoolean, listQuerySchema, requiredText } from "../../core/validation";

export const sendMessageSchema = z.object({
  senderName: requiredText("Name", 100, 2),
  senderEmail: z.union([z.literal(""), z.email("Please provide a valid email.")]).optional(),
  subject: requiredText("Subject", 200, 2),
  message: requiredText("Message", 5000, 2),
  // Honeypot: hidden in the form, so only bots fill it in.
  website: z.string().max(200).optional(),
});

export const messageListQuerySchema = listQuerySchema(["createdAt"] as const).extend({
  isRead: formBoolean.optional(),
});

export const markReadSchema = z.object({ isRead: formBoolean.default(true) });

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type MessageListQuery = z.infer<typeof messageListQuerySchema>;

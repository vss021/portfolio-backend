import { z } from "zod";

import { formBoolean, listQuerySchema, optionalEmail, requiredText } from "@/shared/validation";

export const sendMessageSchema = z.object({
  senderName: requiredText("Name", 100, 2),
  senderEmail: optionalEmail,
  subject: requiredText("Subject", 200, 2),
  message: requiredText("Message", 5000, 2),
  // Honeypot: hidden in the form, so only bots fill it in.
  website: z.string().max(200).optional(),
});

export const listMessagesSchema = listQuerySchema(["createdAt"] as const, { sort: "-createdAt" }).extend({
  isRead: formBoolean.optional(),
});

export const markReadSchema = z.object({ isRead: formBoolean.default(true) });

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type ListMessagesQuery = z.infer<typeof listMessagesSchema>;

import { tenantService } from "@/modules/tenants";
import { TenantRepository } from "@/shared/database";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";
import { logger } from "@/shared/infra/logger";
import { type TenantContext } from "@/shared/tenancy";
import { searchFilter, toSort } from "@/shared/validation";

import { type IMessage, Message } from "./message.model";
import { type ListMessagesQuery, type SendMessageInput } from "./message.schemas";

const repo = new TenantRepository<IMessage>(Message);
const SELECT = "-__v -tenantId";

export const messageService = {
  /** Public submission. Returns null when silently dropped as spam. */
  async send(ctx: TenantContext, { website, senderEmail, ...input }: SendMessageInput) {
    if (!(await tenantService.isContactFormEnabled(ctx.tenantId))) {
      throw ApiError.forbidden("This portfolio is not accepting messages.");
    }
    if (website) {
      // Never log message content.
      logger.warn("Contact form honeypot triggered; message dropped.", { tenantId: ctx.tenantId });
      return null;
    }
    const created = await repo.create(ctx, { ...input, ...(senderEmail && { senderEmail }) });
    return { _id: created._id };
  },

  list(ctx: TenantContext, { page, limit, sort, q, isRead }: ListMessagesQuery) {
    return repo.findPage(ctx, {
      filter: {
        // Messages created before `isRead` existed count as unread.
        ...(isRead === true && { isRead: true }),
        ...(isRead === false && { isRead: { $ne: true } }),
        ...searchFilter(q, ["senderName", "subject"]),
      },
      page,
      limit,
      sort: toSort(sort),
      select: SELECT,
    });
  },

  async setRead(ctx: TenantContext, id: string, isRead: boolean, actor: Actor) {
    const message = await repo.updateById(ctx, id, { $set: { isRead } });
    if (!message) throw ApiError.notFound("Message");
    await eventBus.publish({
      type: isRead ? "message.marked_read" : "message.marked_unread",
      actor,
      tenantId: ctx.tenantId,
      target: { type: "Message", id },
    });
    return message;
  },

  async remove(ctx: TenantContext, id: string, actor: Actor): Promise<void> {
    if (!(await repo.deleteById(ctx, id))) throw ApiError.notFound("Message");
    await eventBus.publish({
      type: "message.deleted",
      actor,
      tenantId: ctx.tenantId,
      target: { type: "Message", id },
    });
  },
};

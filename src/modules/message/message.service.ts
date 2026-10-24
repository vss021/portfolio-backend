import { Actor } from "../../core/contentService";
import { TenantContext } from "../../core/tenancy";
import { TenantRepository } from "../../core/TenantRepository";
import { buildSearchFilter, toSort } from "../../core/validation";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";
import { auditService } from "../audit/audit.service";
import { Tenant } from "../tenant/tenant.model";
import { IMessage, Message } from "./message.model";
import { MessageListQuery, SendMessageInput } from "./message.validation";

const repo = new TenantRepository<IMessage>(Message);
const SELECT = "-__v -tenantId";

export const messageService = {
  /** Public submission. Returns null when silently dropped as spam. */
  async send(ctx: TenantContext, { website, senderEmail, ...input }: SendMessageInput) {
    const tenant = await Tenant.findById(ctx.tenantId).select("settings.contactFormEnabled").lean().exec();
    if (!tenant?.settings?.contactFormEnabled) {
      throw ApiError.forbidden("This portfolio is not accepting messages.");
    }
    if (website) {
      // No message content in logs (FR-074).
      logger.warn("Contact form honeypot triggered; message dropped.", { tenantId: ctx.tenantId });
      return null;
    }
    const created = await repo.create(ctx, { ...input, ...(senderEmail && { senderEmail }) });
    return { _id: created._id };
  },

  list(ctx: TenantContext, { page, limit, sort, q, isRead }: MessageListQuery) {
    return repo.findPaginated(ctx, {
      filter: {
        // Messages created before `isRead` existed count as unread.
        ...(isRead === true && { isRead: true }),
        ...(isRead === false && { isRead: { $ne: true } }),
        ...buildSearchFilter(q, ["senderName", "subject"]),
      },
      page,
      limit,
      sort: toSort(sort),
      select: SELECT,
    });
  },

  async setRead(ctx: TenantContext, id: string, isRead: boolean) {
    const message = await repo.updateById(ctx, id, { $set: { isRead } });
    if (!message) throw ApiError.notFound("Message");
    return message;
  },

  async remove(ctx: TenantContext, id: string, actor: Actor): Promise<void> {
    if (!(await repo.deleteById(ctx, id))) throw ApiError.notFound("Message");
    await auditService.record({
      action: "message.deleted",
      actorUserId: actor.userId,
      requestId: actor.requestId,
      tenantId: ctx.tenantId,
      targetType: "Message",
      targetId: id,
    });
  },
};

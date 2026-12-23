import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";

import { type ListMessagesQuery, type SendMessageInput } from "./message.schemas";
import { messageService } from "./message.service";

export const messageController = {
  send: asyncHandler(async (req: Request<object, unknown, SendMessageInput>, res: Response) => {
    const data = await messageService.send(req.tenantContext!, req.body);
    // Identical response for honeypot hits so bots get no signal.
    respond(res, 201, { message: "Message sent successfully!", ...(data && { data }) });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const { items, meta } = await messageService.list(
      req.tenantContext!,
      req.query as unknown as ListMessagesQuery,
    );
    respond(res, 200, { data: items, meta });
  }),

  markRead: asyncHandler(
    async (req: Request<{ id: string }, unknown, { isRead: boolean }>, res: Response) => {
      const data = await messageService.setRead(
        req.tenantContext!,
        req.params.id,
        req.body.isRead,
        actorOf(req),
      );
      respond(res, 200, { message: "Message updated.", data });
    },
  ),

  remove: asyncHandler(async (req: Request<{ id: string }>, res: Response) => {
    await messageService.remove(req.tenantContext!, req.params.id, actorOf(req));
    respond(res, 200, { message: "Message deleted successfully." });
  }),
};

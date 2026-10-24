import { Request, Response } from "express";
import { actorOf } from "../../core/contentController";
import { respond } from "../../utils/ApiResponse";
import { catchAsync } from "../../utils/catchAsync";
import { messageService } from "./message.service";
import { MessageListQuery, SendMessageInput } from "./message.validation";

type IdParams = { id: string };

export const messageController = {
  send: catchAsync(async (req: Request<object, unknown, SendMessageInput>, res: Response) => {
    const data = await messageService.send(req.tenantContext!, req.body);
    // Identical response for honeypot hits so bots get no signal.
    respond(res, 201, { message: "Message sent successfully!", ...(data && { data }) });
  }),

  list: catchAsync(async (req: Request, res: Response) => {
    const { items, meta } = await messageService.list(req.tenantContext!, req.query as unknown as MessageListQuery);
    respond(res, 200, { data: items, meta, legacyKey: "messages" });
  }),

  markRead: catchAsync(async (req: Request<IdParams, unknown, { isRead: boolean }>, res: Response) => {
    const data = await messageService.setRead(req.tenantContext!, req.params.id, req.body.isRead);
    respond(res, 200, { message: "Message updated.", data });
  }),

  remove: catchAsync(async (req: Request<IdParams>, res: Response) => {
    await messageService.remove(req.tenantContext!, req.params.id, actorOf(req));
    respond(res, 200, { message: "Message deleted successfully." });
  }),
};

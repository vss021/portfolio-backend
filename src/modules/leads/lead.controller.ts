import { type Request, type Response } from "express";

import { actorOf, asyncHandler, respond } from "@/shared/http";

import {
  type AcceptInvitationInput,
  type AddActivityInput,
  type AddNoteInput,
  type BookingInput,
  type ChangeStageInput,
  type ListLeadsQuery,
  type UpdateLeadInput,
  type UpdateNoteInput,
} from "./lead.schemas";
import { leadService } from "./lead.service";

interface IdParams {
  id: string;
}

interface TokenParams {
  token: string;
}

interface NoteParams extends IdParams {
  noteId: string;
}

export const leadController = {
  submitBooking: asyncHandler(async (req: Request<object, unknown, BookingInput>, res: Response) => {
    await leadService.submit(req.body, req.id);
    // Same response for honeypot hits and duplicates: no signal to bots or scrapers.
    respond(res, 201, { message: "Thanks! We received your request and will contact you shortly." });
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const { items, meta } = await leadService.list(req.query as unknown as ListLeadsQuery, actorOf(req));
    respond(res, 200, { data: items, meta });
  }),

  board: asyncHandler(async (req: Request, res: Response) => {
    const q = typeof req.query.q === "string" ? req.query.q.slice(0, 100) : undefined;
    respond(res, 200, { data: await leadService.board(q) });
  }),

  get: asyncHandler(async (req: Request<IdParams>, res: Response) => {
    respond(res, 200, { data: await leadService.get(req.params.id) });
  }),

  changeStage: asyncHandler(async (req: Request<IdParams, unknown, ChangeStageInput>, res: Response) => {
    const data = await leadService.changeStage(req.params.id, req.body, actorOf(req));
    respond(res, 200, { message: "Stage updated.", data });
  }),

  update: asyncHandler(async (req: Request<IdParams, unknown, UpdateLeadInput>, res: Response) => {
    respond(res, 200, {
      message: "Lead updated.",
      data: await leadService.update(req.params.id, req.body, actorOf(req)),
    });
  }),

  addActivity: asyncHandler(async (req: Request<IdParams, unknown, AddActivityInput>, res: Response) => {
    const data = await leadService.addActivity(req.params.id, req.body, actorOf(req));
    respond(res, 201, { message: "Activity recorded.", data });
  }),

  addNote: asyncHandler(async (req: Request<IdParams, unknown, AddNoteInput>, res: Response) => {
    const data = await leadService.addNote(req.params.id, req.body, actorOf(req));
    respond(res, 201, { message: "Note added.", data });
  }),

  updateNote: asyncHandler(async (req: Request<NoteParams, unknown, UpdateNoteInput>, res: Response) => {
    const data = await leadService.updateNote(req.params.id, req.params.noteId, req.body, actorOf(req));
    respond(res, 200, { message: "Note updated.", data });
  }),

  deleteNote: asyncHandler(async (req: Request<NoteParams>, res: Response) => {
    const data = await leadService.deleteNote(req.params.id, req.params.noteId, actorOf(req));
    respond(res, 200, { message: "Note deleted.", data });
  }),

  resendInvitation: asyncHandler(async (req: Request<IdParams>, res: Response) => {
    const data = await leadService.resendInvitation(req.params.id, actorOf(req));
    respond(res, 200, { message: "Invitation sent.", data });
  }),

  getInvitation: asyncHandler(async (req: Request<TokenParams>, res: Response) => {
    respond(res, 200, { data: await leadService.getInvitation(req.params.token) });
  }),

  acceptInvitation: asyncHandler(
    async (req: Request<TokenParams, unknown, AcceptInvitationInput>, res: Response) => {
      const data = await leadService.acceptInvitation(req.params.token, req.body.password, actorOf(req));
      respond(res, 201, { message: "Invitation accepted. Your workspace is ready.", data });
    },
  ),
};

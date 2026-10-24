import { NextFunction, Request, RequestHandler, Response } from "express";

/** Forwards rejected promises from async handlers to the error middleware. */
export const catchAsync =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <Req extends Request<any, any, any, any> = Request>(
    fn: (req: Req, res: Response, next: NextFunction) => Promise<unknown>
  ): RequestHandler =>
  (req, res, next) => {
    fn(req as Req, res, next).catch(next);
  };

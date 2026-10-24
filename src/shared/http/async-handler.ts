import { type NextFunction, type Request, type RequestHandler, type Response } from "express";

/**
 * Wraps an async route handler so a rejected promise reaches the error
 * middleware instead of becoming an unhandled rejection.
 */
export const asyncHandler =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- accepts handlers typed with any Request generics
  <Req extends Request<any, any, any, any> = Request>(
      fn: (req: Req, res: Response, next: NextFunction) => Promise<unknown>,
    ): RequestHandler =>
    (req, res, next) => {
      fn(req as Req, res, next).catch(next);
    };

import { RequestHandler, Router } from "express";

/**
 * Registers a resource on both the canonical REST paths and the legacy verb
 * paths the existing dashboard calls, so clients can migrate gradually:
 *
 *   list   GET    /            | GET    /getall
 *   get    GET    /:id         | GET    /get/:id
 *   create POST   /            | POST   /add
 *   update PATCH  /:id         | PUT    /update/:id   (PUT /:id also accepted)
 *   remove DELETE /:id         | DELETE /delete/:id
 */
export interface CrudHandlers {
  list?: RequestHandler[];
  get?: RequestHandler[];
  create?: RequestHandler[];
  update?: RequestHandler[];
  remove?: RequestHandler[];
}

export const crudRoutes = (handlers: CrudHandlers, router: Router = Router()): Router => {
  // Literal legacy paths are registered before "/:id" so they are not
  // captured as ids.
  if (handlers.list) router.get(["/", "/getall"], ...handlers.list);
  if (handlers.get) router.get(["/get/:id", "/:id"], ...handlers.get);
  if (handlers.create) router.post(["/", "/add"], ...handlers.create);
  if (handlers.update) {
    router.put(["/update/:id", "/:id"], ...handlers.update);
    router.patch("/:id", ...handlers.update);
  }
  if (handlers.remove) router.delete(["/delete/:id", "/:id"], ...handlers.remove);
  return router;
};

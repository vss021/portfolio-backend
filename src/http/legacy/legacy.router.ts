/**
 * DEPRECATED pre-v1 routes, kept only for the current frontend until it
 * migrates to /auth, /client and /public (frontend phase). Everything legacy
 * lives in this folder: delete the folder + its mount in v1.router.ts to
 * remove it.
 *
 * Legacy routes reuse the SAME controllers, validation and tenant middleware
 * as the new families (so the isolation tests cover them); only the response
 * shape (legacy-response.ts) and a few account endpoints differ.
 */
import { type NextFunction, type Request, type RequestHandler, type Response, Router } from "express";

import { authController, authenticate, authSchemas, optionalAuthenticate } from "@/modules/auth";
import {
  CONTENT_RESOURCES,
  type ContentResource,
  listMessagesSchema,
  messageController,
  PROFILE_FILE_RULES,
  profileController,
  sendMessageSchema,
  tenantGuards,
} from "@/modules/portfolio";
import { requireTenantAccess, resolvePublicTenant } from "@/modules/tenants";
import { ApiError } from "@/shared/http";
import { authLimiter, contactLimiter } from "@/shared/http/middleware/rate-limit";
import { publicCache } from "@/shared/http/middleware/security";
import { validateFiles } from "@/shared/http/middleware/upload";
import { validate } from "@/shared/http/middleware/validate";
import { type Permission, PERMISSIONS } from "@/shared/rbac";
import { idParamSchema } from "@/shared/validation";

import { legacyAccountController, legacyProfileUpdateSchema } from "./legacy-account.controller";
import { type LegacyKeys, legacyShape } from "./legacy-response";

/** Answers 405 with an `Allow` header for a method a path no longer accepts. */
const methodNotAllowed =
  (allow: string): RequestHandler =>
  (_req, res, next) => {
    res.setHeader("Allow", allow);
    next(new ApiError("METHOD_NOT_ALLOWED", `Use ${allow} for this endpoint.`));
  };

/** Old path prefixes and response keys per content resource. */
const LEGACY_CONTENT: Record<string, { paths: string[]; keys: LegacyKeys }> = {
  "/projects": { paths: ["/project", "/projects"], keys: { list: "projects", item: "project" } },
  "/skills": { paths: ["/skill", "/skills"], keys: { list: "skills", item: "skill" } },
  "/timelines": { paths: ["/timeline", "/timelines"], keys: { list: "timelines", item: "timeline" } },
  "/software-applications": {
    paths: ["/softwareapplication", "/software-applications"],
    keys: { list: "softwareApplications", item: "softwareApplication" },
  },
};

/**
 * Reads shared by the public portfolio and the dashboard:
 *  - signed-in Client Admin → own tenant, drafts included
 *  - anyone else            → publishable key, or LEGACY_PUBLIC_TENANT_ID
 */
const resolveReadTenant: RequestHandler[] = [
  optionalAuthenticate,
  (req: Request, res: Response, next: NextFunction) =>
    req.user?.tenantId
      ? requireTenantAccess("read")(req, res, next)
      : resolvePublicTenant({ allowLegacyDefault: true })(req, res, next),
];

/** The old dashboard has no publish button: content it creates is published immediately. */
const publishByDefault: RequestHandler = (req, _res, next) => {
  const body = req.body as Record<string, unknown> | undefined;
  if (body && body.status === undefined) body.status = "published";
  next();
};

const writeGuard = (permission: Permission = PERMISSIONS.PORTFOLIO_WRITE): RequestHandler[] => [
  authenticate,
  ...tenantGuards.write(permission),
];

/** `/getall`, `/get/:id`, `/add`, `/update/:id`, `/delete/:id` (+ the REST spellings). */
const legacyContentRouter = (r: ContentResource): Router => {
  const c = r.controller;
  const files = r.files ?? { create: {}, update: {} };
  const update = [
    ...writeGuard(),
    validateFiles(files.update),
    validate({ params: idParamSchema, body: r.schemas.update }),
    c.update,
  ];
  return Router()
    .get(["/", "/getall"], ...resolveReadTenant, publicCache(), validate({ query: r.schemas.list }), c.list)
    .post(
      ["/", "/add"],
      ...writeGuard(),
      validateFiles(files.create),
      publishByDefault,
      validate({ body: r.schemas.create }),
      c.create,
    )
    .get(
      ["/get/:id", "/:id"],
      ...resolveReadTenant,
      publicCache(),
      validate({ params: idParamSchema }),
      c.get,
    )
    .put(["/update/:id", "/:id"], ...update)
    .patch("/:id", ...update)
    .delete(["/delete/:id", "/:id"], ...writeGuard(), validate({ params: idParamSchema }), c.remove);
};

const legacyMessagesRouter = (): Router =>
  Router()
    .post(
      "/send",
      resolvePublicTenant({ allowLegacyDefault: true }),
      contactLimiter,
      validate({ body: sendMessageSchema }),
      messageController.send,
    )
    .get(
      ["/", "/getall"],
      authenticate,
      ...tenantGuards.read(PERMISSIONS.MESSAGES_READ),
      validate({ query: listMessagesSchema }),
      messageController.list,
    )
    .delete(
      ["/delete/:id", "/:id"],
      ...writeGuard(PERMISSIONS.MESSAGES_DELETE),
      validate({ params: idParamSchema }),
      messageController.remove,
    );

const legacyUserRouter = (): Router => {
  const profileUpdate = [
    ...writeGuard(),
    validateFiles(PROFILE_FILE_RULES),
    validate({ body: legacyProfileUpdateSchema }),
    legacyAccountController.updateProfile,
  ];
  const changePassword = [
    authenticate,
    validate({ body: authSchemas.changePasswordSchema }),
    authController.changePassword,
  ];

  return (
    Router()
      .post("/login", authLimiter, validate({ body: authSchemas.loginSchema }), legacyAccountController.login)
      .post("/logout", authController.logout)
      // Logging out changes state, so it must not be a GET (CSRF via <img src>).
      .get("/logout", methodNotAllowed("POST"))
      .get("/me", authenticate, legacyAccountController.me)
      .get(
        "/portfolio",
        resolvePublicTenant({ allowLegacyDefault: true }),
        publicCache(120),
        profileController.getPublic,
      )
      .post(
        "/password/forgot",
        authLimiter,
        validate({ body: authSchemas.forgotPasswordSchema }),
        authController.forgotPassword,
      )
      .put(
        "/password/reset/:token",
        authLimiter,
        validate({ params: authSchemas.resetTokenParamsSchema, body: authSchemas.resetPasswordSchema }),
        legacyAccountController.resetPassword,
      )
      .put(["/me/profile/update", "/update/profile"], ...profileUpdate)
      .put(["/password/update", "/update/password"], ...changePassword)
  );
};

export const legacyRouter = (): Router => {
  const router = Router();
  for (const resource of CONTENT_RESOURCES) {
    const legacy = LEGACY_CONTENT[resource.path];
    if (legacy) router.use(legacy.paths, legacyShape(legacy.keys), legacyContentRouter(resource));
  }
  router.use(["/message", "/messages"], legacyShape({ list: "messages" }), legacyMessagesRouter());
  router.use("/user", legacyShape({ item: "user" }), legacyUserRouter());
  return router;
};

/** Auth module: login, sessions, password lifecycle, and the `authenticate` middleware. */
export { authController } from "./auth.controller";
export { authenticate, optionalAuthenticate } from "./auth.middleware";
export { authRouter } from "./auth.routes";
export * as authSchemas from "./auth.schemas";
export { authService, type Session } from "./auth.service";
export { AuthSession } from "./session.model";
export { type SessionMeta, sessionService } from "./session.service";
export { sessionCookie, sessionMetaOf } from "./session-cookie";
export { tokenService } from "./token.service";

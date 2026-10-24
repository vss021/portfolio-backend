import { Router } from "express";
import { publicKeyLimiter, messageLimiter } from "../middlewares/rateLimit.middleware";
import { publicCache } from "../middlewares/security.middleware";
import { resolvePublicTenant } from "../middlewares/tenant.middleware";
import { validate } from "../middlewares/validate.middleware";
import { messageController } from "../modules/message/message.controller";
import { sendMessageSchema } from "../modules/message/message.validation";
import { portfolioProfileController } from "../modules/portfolioProfile/portfolioProfile.controller";
import { CONTENT_RESOURCES } from "./content";
import { z } from "zod";

/**
 * /api/v1/public: read-only published data, tenant resolved from the
 * publishable key. No cookies, no sessions, no drafts (PRD §6.3).
 */
const router = Router();

router.use(resolvePublicTenant(), publicKeyLimiter);

const portfolio = Router();
portfolio.use(publicCache());
portfolio.get("/profile", portfolioProfileController.getPublic);
for (const r of CONTENT_RESOURCES) {
  portfolio.get(r.path, validate({ query: r.listQuery }), r.controller.list);
  // `:id` accepts an ObjectId or (projects) a slug.
  portfolio.get(
    `${r.path}/:id`,
    validate({ params: z.object({ id: z.string().trim().min(1).max(100) }) }),
    r.controller.get
  );
}
router.use("/portfolio", portfolio);

router.post("/contact-messages", messageLimiter, validate({ body: sendMessageSchema }), messageController.send);

export default router;

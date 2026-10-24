import { logger } from "@/shared/infra/logger";

/** Who caused something. */
export interface Actor {
  userId?: string | undefined;
  requestId?: string | undefined;
}

/**
 * Something that happened in the domain (`auth.login`, `content.published`,
 * `tenant_key.rotated`, …). Modules publish events; other modules (audit
 * today, notifications later) subscribe, so publishers never import them.
 *
 * `metadata` must contain non-sensitive values only: never passwords,
 * tokens, full keys or message bodies.
 */
export interface DomainEvent {
  type: string;
  actor?: Actor;
  actorType?: "user" | "system" | "api_key";
  tenantId?: string | undefined;
  target?: { type: string; id?: string | undefined };
  outcome?: "success" | "failure";
  reason?: string | undefined;
  metadata?: Record<string, string | number | boolean | null>;
}

type Handler = (event: DomainEvent) => Promise<void> | void;

/**
 * Minimal in-process event bus. `publish` awaits all handlers so effects are
 * visible to the caller (and tests); a failing handler is logged and never
 * fails the business operation that already committed.
 */
class EventBus {
  readonly #handlers = new Set<Handler>();

  subscribe(handler: Handler): () => void {
    this.#handlers.add(handler);
    return () => this.#handlers.delete(handler);
  }

  async publish(event: DomainEvent): Promise<void> {
    await Promise.all(
      [...this.#handlers].map(async (handler) => {
        try {
          await handler(event);
        } catch (err) {
          logger.error(`Event handler failed for "${event.type}"`, { err });
        }
      }),
    );
  }
}

export const eventBus = new EventBus();

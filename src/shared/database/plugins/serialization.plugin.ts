import { type Schema } from "mongoose";

/**
 * Hides internal fields whenever a hydrated document is serialised, so a
 * controller can never leak them by accident. (Lean reads use explicit
 * projections instead.)
 */
export const serializationPlugin = (schema: Schema, hiddenFields: readonly string[] = []): void => {
  const hidden = ["__v", ...hiddenFields];
  const transform = (_doc: unknown, ret: Record<string, unknown>) => {
    for (const field of hidden) delete ret[field];
    return ret;
  };
  schema.set("toJSON", { transform });
  schema.set("toObject", { transform });
};

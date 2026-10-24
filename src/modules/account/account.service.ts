import { type PanelPreferences, userService, type UserView } from "@/modules/users";
import { type Actor, eventBus } from "@/shared/events";
import { ApiError } from "@/shared/http";

import { type UpdatePreferencesInput, type UpdateProfileInput } from "./account.schemas";

/**
 * Self-service for the signed-in user (both roles): personal profile and
 * dashboard preferences. Every method acts on `userId` from the session, so
 * there is no way to address another account.
 */
export const accountService = {
  async get(userId: string): Promise<UserView> {
    const user = await userService.findView(userId);
    if (!user) throw ApiError.unauthenticated();
    return user;
  },

  async updateProfile(
    userId: string,
    { email, currentPassword, ...profile }: UpdateProfileInput,
    actor: Actor,
  ): Promise<UserView> {
    const before = await accountService.get(userId);
    const emailChanged = email !== undefined && email !== before.email;
    if (emailChanged) await userService.changeEmail(userId, email, currentPassword);

    const user = await userService.updateProfile(userId, profile);
    const changed = (Object.keys(profile) as (keyof typeof profile)[]).filter(
      (k) => (profile[k] || null) !== before[k],
    );
    await eventBus.publish({
      type: "account.profile_updated",
      actor,
      tenantId: user.tenantId ?? undefined,
      target: { type: "user", id: userId },
      metadata: { fields: changed.join(",") || null, emailChanged },
    });
    return user;
  },

  async updatePreferences(
    userId: string,
    changes: UpdatePreferencesInput,
    actor: Actor,
  ): Promise<PanelPreferences> {
    const preferences = await userService.updatePreferences(userId, changes);
    await eventBus.publish({
      type: "account.preferences_updated",
      actor,
      target: { type: "user", id: userId },
      metadata: { keys: Object.keys(changes).join(",") },
    });
    return preferences;
  },

  async resetPreferences(userId: string, actor: Actor): Promise<PanelPreferences> {
    const preferences = await userService.resetPreferences(userId);
    await eventBus.publish({
      type: "account.preferences_reset",
      actor,
      target: { type: "user", id: userId },
    });
    return preferences;
  },
};

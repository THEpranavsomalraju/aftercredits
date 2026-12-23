import { answerWith, refuse } from "@/lib/api/answers";
import type { ProfileAnswer, ProfileDetails } from "./details";
import { USERNAME_REASONS } from "./username";

/**
 * Reads or writes a profile in the database and makes the route's answer, for every route under /api/v1/me/profile.
 * "taken" is a username someone else has.
 */
export function answerWithProfile(work: () => Promise<ProfileDetails | null | "taken">): Promise<Response> {
  return answerWith("Profiles can’t be saved on this copy yet.", async () => {
    const profile = await work();
    if (profile === "taken") return refuse(409, USERNAME_REASONS.taken);
    return Response.json({ keptIn: "account", profile } satisfies ProfileAnswer);
  });
}

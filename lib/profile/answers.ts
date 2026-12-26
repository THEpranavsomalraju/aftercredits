import { answerWith, refuse } from "@/lib/api/answers";
import type { ProfileAnswer, ProfileDetails } from "./details";
import { myPictureVersion } from "./picture-saved";
import { USERNAME_REASONS } from "./username";

/**
 * Reads or writes a profile in the database and makes the route's answer, for every route under /api/v1/me/profile.
 * "taken" is a username someone else has. The answer also names the person's profile picture, when they have one.
 */
export function answerWithProfile(userId: string, work: () => Promise<ProfileDetails | null | "taken">): Promise<Response> {
  return answerWith("Profiles can’t be saved on this copy yet.", async () => {
    const profile = await work();
    if (profile === "taken") return refuse(409, USERNAME_REASONS.taken);
    // Read after the work, so the answer is what the account holds now. `userId` is the id requireUser() gave.
    const picture = await myPictureVersion(userId);
    return Response.json({ keptIn: "account", profile, picture } satisfies ProfileAnswer);
  });
}

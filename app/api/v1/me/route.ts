import { answerWith, check, refuse, sentBody } from "@/lib/api/answers";
import { deleteAccount, deleteAccountSchema } from "@/lib/auth/delete-account";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { createClient } from "@/lib/supabase/server";

/** Deletes the signed-in person's account and everything in it, once they have typed their username. */
export async function DELETE(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("profile-write", user.id);
  if (over) return over;

  const body = check(deleteAccountSchema, await sentBody(request));
  if (body instanceof Response) return body;

  return answerWith("This copy has no accounts to delete.", async () => {
    if (!(await deleteAccount(user.id, body.username))) return refuse(400, "That isn’t your username.");
    await forgetSignIn();
    return Response.json({ deleted: true });
  });
}

/**
 * Takes the sign-in out of this browser. The account is gone by now, so Supabase refuses this sign-in already, here
 * and on every other device. A failure must not reach the person as "Nothing was changed".
 */
async function forgetSignIn(): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
  } catch (error) {
    console.error("A deleted account’s sign-in could not be taken out of the browser.", error);
  }
}

import { cookies } from "next/headers";
import { answerWith, check, refuse, sentBody } from "@/lib/api/answers";
import { deleteAccount, deleteAccountSchema } from "@/lib/auth/delete-account";
import { MAY_BE_DELETED, NOT_YOUR_USERNAME } from "@/lib/auth/delete-account-lines";
import { requireUser } from "@/lib/auth/session";
import { HAS_USERNAME_COOKIE } from "@/lib/config";
import { logDatabaseFailure } from "@/lib/db";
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
    try {
      if (!(await deleteAccount(user.id, body.username))) return refuse(400, NOT_YOUR_USERNAME);
    } catch (error) {
      // The connection can be lost after the delete went through, so the usual "Nothing was changed" could be untrue.
      logDatabaseFailure(error);
      return refuse(503, MAY_BE_DELETED);
    }
    await forgetSignIn();
    return Response.json({ deleted: true });
  });
}

/**
 * Takes the sign-in out of this browser. The account is gone by now, so requireUser() refuses this sign-in already,
 * here and on every other device. A failure must not reach the person as an account that was not deleted.
 */
async function forgetSignIn(): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut({ scope: "local" });
    // The sign-in gate (proxy.ts) remembers in this cookie that the person has a username. They no longer do.
    (await cookies()).delete(HAS_USERNAME_COOKIE);
  } catch (error) {
    console.error("A deleted account’s sign-in could not be taken out of the browser.", error);
  }
}

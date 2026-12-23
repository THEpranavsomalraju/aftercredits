import { refuseChangedAccount } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithFollows, cannotFollowYourself, followingFull, personNotFound } from "@/lib/people/answers";
import { follow, unfollow } from "@/lib/people/follows";
import { followAddressSchema, type FollowedAnswer, type UnfollowedAnswer } from "@/lib/people/wire";

type Context = { params: Promise<{ username: string }> };

/**
 * Makes the signed-in person follow whoever has this username: 201 with the follow as saved. Sending it again is
 * a 200 with the row that was there, untouched, so a follow with no answer can be sent again.
 *
 * A username nobody has, a person a block stands between, and text that could never be a username all answer
 * the same 404.
 */
export async function PUT(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("follows-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the page of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is the address a username at all? One that is not is nobody, like any username nobody has.
  const person = followAddressSchema.safeParse(await params);

  // 4. Do the work, as user.id.
  return answerWithFollows(async () => {
    if (!person.success) return personNotFound();
    const outcome = await follow(user.id, person.data.username);
    if (outcome === "not-found") return personNotFound();
    if (outcome === "yourself") return cannotFollowYourself();
    if (outcome === "full") return followingFull();
    return Response.json({ followed: outcome.followed } satisfies FollowedAnswer, { status: outcome.made ? 201 : 200 });
  });
}

/**
 * Stops the signed-in person following whoever has this username. A person who was not followed, and a username
 * nobody has, answer the same 404, which the browser treats as done.
 */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("follows-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const person = followAddressSchema.safeParse(await params);

  return answerWithFollows(async () => {
    if (!person.success) return personNotFound();
    const unfollowed = await unfollow(user.id, person.data.username);
    if (unfollowed === null) return personNotFound();
    return Response.json({ unfollowed } satisfies UnfollowedAnswer);
  });
}

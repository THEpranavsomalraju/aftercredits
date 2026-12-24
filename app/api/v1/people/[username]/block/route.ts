import { refuseChangedAccount } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithBlocks, blocksFull, cannotBlockYourself, personNotFound } from "@/lib/people/answers";
import { block, unblock } from "@/lib/people/blocks";
import { blockAddressSchema, type BlockedAnswer, type UnblockedAnswer } from "@/lib/people/wire";

type Context = { params: Promise<{ username: string }> };

/**
 * Makes the signed-in person block whoever has this username: 201 with the block as saved. Sending it again is
 * a 200 with the row that was there, untouched, so a block with no answer can be sent again. Any follow between
 * the two ends with it.
 *
 * A username nobody has, a person who has blocked the asker, and text that could never be a username all answer
 * the same 404, so nobody can learn from this that they were blocked. The person blocked is never told, by this
 * route or any other.
 */
export async function PUT(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("blocks-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the page of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is the address a username at all? One that is not is nobody, like any username nobody has.
  const person = blockAddressSchema.safeParse(await params);

  // 4. Do the work, as user.id.
  return answerWithBlocks(async () => {
    if (!person.success) return personNotFound();
    const outcome = await block(user.id, person.data.username);
    if (outcome === "not-found") return personNotFound();
    if (outcome === "yourself") return cannotBlockYourself();
    if (outcome === "full") return blocksFull();
    return Response.json({ blocked: outcome.blocked } satisfies BlockedAnswer, { status: outcome.made ? 201 : 200 });
  });
}

/**
 * Takes back the signed-in person's block of whoever has this username. A person who was not blocked answers
 * the same 200, so an unblock with no answer can be sent again. A username nobody has, and a person who has
 * blocked the asker, answer the same 404.
 */
export async function DELETE(request: Request, { params }: Context) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const over = await refuseOverLimit("blocks-write", user.id);
  if (over) return over;

  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  const person = blockAddressSchema.safeParse(await params);

  return answerWithBlocks(async () => {
    if (!person.success) return personNotFound();
    const unblocked = await unblock(user.id, person.data.username);
    if (unblocked === null) return personNotFound();
    if (unblocked === "yourself") return cannotBlockYourself();
    return Response.json({ unblocked } satisfies UnblockedAnswer);
  });
}

import { answerWith, check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { saveFeedback } from "@/lib/feedback/saved";
import { newFeedbackSchema, type FeedbackAnswer } from "@/lib/feedback/wire";
import { refuseOverLimit } from "@/lib/limits";

/**
 * Takes one message from "Report a problem": 201 with the row as saved. Who sent it is the person signed in,
 * never anything that was sent. The message is kept in the database and goes nowhere else.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const over = await refuseOverLimit("feedback-write", user.id);
  if (over) return over;

  const sent = check(newFeedbackSchema, await sentBody(request));
  if (sent instanceof Response) return sent;

  const answer = await answerWith("This copy has nowhere to keep it yet.", async () =>
    Response.json({ feedback: await saveFeedback(user.id, sent) } satisfies FeedbackAnswer, { status: 201 }),
  );
  // It holds what the person wrote, so nothing between the server and them may keep it.
  answer.headers.set("Cache-Control", "private, no-store");
  return answer;
}

import { z } from "zod";
import { recordAdminAction } from "@/lib/admin/actions";
import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import { check, sentBody } from "@/lib/api/answers";
import { refuseOverLimit } from "@/lib/limits";
import { idSchema } from "@/lib/logs/wire";
import { appealNotFound } from "@/lib/reviews/check/answers";
import { ruleOnAppeal } from "@/lib/reviews/check/appeals";
import { appealRulingSchema, type AppealRuledAnswer } from "@/lib/reviews/check/wire";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/**
 * A person's decision on one open appeal (#44), named by its log's id: `{ ruling: "moved" }` puts the text in
 * Reviews until its words change, whatever the check says, and `{ ruling: "kept" }` leaves it in Thoughts.
 * Admins only: anyone else gets a 404. An appeal that is not open, or whose words changed since, is not found.
 */
export async function POST(request: Request, { params }: Context) {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  const appeal = check(paramsSchema, await params);
  if (appeal instanceof Response) return appeal;
  const sent = check(appealRulingSchema, await sentBody(request));
  if (sent instanceof Response) return sent;

  return answerWithAdmin(async () => {
    const saved = await ruleOnAppeal(appeal.id, sent.ruling);
    if (!saved) return appealNotFound();
    recordAdminAction(admin.id, { action: "rule-on-appeal", review: saved.logId, ruling: saved.status });
    return Response.json({ appeal: saved } satisfies AppealRuledAnswer);
  });
}

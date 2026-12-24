import { answerWithAdmin } from "@/lib/admin/answers";
import { requireAdmin } from "@/lib/admin/session";
import { refuseOverLimit } from "@/lib/limits";
import { openAppeals } from "@/lib/reviews/check/appeals";
import type { AdminReviewAppealsAnswer } from "@/lib/reviews/check/wire";

/**
 * The open appeals (#44), the oldest first: each a text its writer says is a review, with its film and what the
 * check found in it. Admins only: anyone else gets a 404. Never words their writer has since changed or hidden.
 */
export async function GET() {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  return answerWithAdmin(async () => Response.json((await openAppeals()) satisfies AdminReviewAppealsAnswer));
}

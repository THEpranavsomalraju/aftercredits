import { answerWithAdmin } from "@/lib/admin/answers";
import { openReports } from "@/lib/admin/saved";
import { requireAdmin } from "@/lib/admin/session";
import type { AdminReportsAnswer } from "@/lib/admin/wire";

/** The oldest open reports, each with who made it and what it is about. Admins only: anyone else gets a 404. */
export async function GET() {
  await requireAdmin();

  return answerWithAdmin(async () => Response.json((await openReports()) satisfies AdminReportsAnswer));
}

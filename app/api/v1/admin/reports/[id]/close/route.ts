import { recordAdminAction } from "@/lib/admin/actions";
import { answerWithAdmin, reportNotFound, reviewNotRemoved } from "@/lib/admin/answers";
import { closeReport } from "@/lib/admin/saved";
import { requireAdmin } from "@/lib/admin/session";
import { refuseOverLimit } from "@/lib/limits";
import { adminIdSchema, closeReportSchema, type ClosedReportAnswer } from "@/lib/admin/wire";
import { check, sentBody } from "@/lib/api/answers";

type Context = { params: Promise<{ id: string }> };

/**
 * Closes a report with what was decided about it. Admins only: anyone else gets a 404. Closing one that is
 * closed already changes nothing and answers the same. "review-removed" is refused while the review is still up.
 */
export async function POST(request: Request, { params }: Context) {
  const admin = await requireAdmin();
  const over = await refuseOverLimit("admin", admin.id);
  if (over) return over;

  const report = check(adminIdSchema, await params);
  if (report instanceof Response) return report;
  const decided = check(closeReportSchema, await sentBody(request));
  if (decided instanceof Response) return decided;

  return answerWithAdmin(async () => {
    const closed = await closeReport(report.id, decided.outcome);
    if (!closed) return reportNotFound();
    if (closed === "not-removed") return reviewNotRemoved();
    if (closed.made) recordAdminAction(admin.id, { action: "close-report", report: closed.report.id, outcome: decided.outcome });
    return Response.json({ report: closed.report } satisfies ClosedReportAnswer);
  });
}

import { check, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { answerWithReports, ownReport, reportsFull } from "@/lib/reports/answers";
import { saveReport } from "@/lib/reports/saved";
import { newReportSchema, type ReportAnswer } from "@/lib/reports/wire";

/**
 * Reports a review or a person: 201 with the report as saved. Reporting the same one again while the first
 * report is open saves nothing new: it is a 200 with the report that was there.
 *
 * The answer never depends on whether the review or the person can be found. One that does not exist, is
 * private, was removed, or is across a block is answered exactly like one the reporter can see, so a report
 * cannot be used to find out what exists. The person reported is never told, by this route or any other.
 */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;

  const report = check(newReportSchema, await sentBody(request));
  if (report instanceof Response) return report;

  return answerWithReports(async () => {
    const saved = await saveReport(user.id, report);
    if (saved === "own") return ownReport();
    if (saved === "full") return reportsFull();
    return Response.json({ report: saved.report } satisfies ReportAnswer, { status: saved.made ? 201 : 200 });
  });
}

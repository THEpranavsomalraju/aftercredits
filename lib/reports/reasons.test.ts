import { describe, expect, it, vi } from "vitest";
import { REPORT_DETAILS_MAX_CHARS, REPORT_REASONS } from "@/lib/config";
import { reasonsFor, reportReason, REPORT_NOT_SENT, sendReport } from "./reasons";
import { newReportSchema } from "./wire";

const SPAM = REPORT_REASONS.find((reason) => reason.id === "spam")!;

describe("reasonsFor", () => {
  it("offers a review every reason, and a person every reason that is not about a review's words", () => {
    expect(reasonsFor("review").map((reason) => reason.id)).toEqual(REPORT_REASONS.map((reason) => reason.id));
    expect(reasonsFor("person").map((reason) => reason.id)).toEqual(["harassment", "hate", "spam", "other"]);
  });

  it("has no two reasons with the same id or the same words", () => {
    expect(new Set(REPORT_REASONS.map((reason) => reason.id)).size).toBe(REPORT_REASONS.length);
    expect(new Set(REPORT_REASONS.map((reason) => reason.label)).size).toBe(REPORT_REASONS.length);
  });
});

describe("reportReason", () => {
  it("is the words of the choice alone when nothing was typed", () => {
    expect(reportReason(SPAM, "")).toBe("Spam");
    expect(reportReason(SPAM, "  \n ")).toBe("Spam");
  });

  it("puts what was typed after the choice, tidied", () => {
    expect(reportReason(SPAM, "  The same link under every film. ")).toBe("Spam: The same link under every film.");
  });

  it("always fits what the route takes, for every reason and the longest text", () => {
    for (const reason of REPORT_REASONS) {
      const sent = { target: { type: "review", id: "00000000-0000-4000-8000-000000000001" }, reason: reportReason(reason, "x".repeat(REPORT_DETAILS_MAX_CHARS * 2)) };
      expect(newReportSchema.safeParse(sent).success).toBe(true);
      expect(sent.reason).toBe(`${reason.label}: ${"x".repeat(REPORT_DETAILS_MAX_CHARS)}`);
    }
  });
});

describe("sendReport", () => {
  const target = { type: "person", username: "mara_k" } as const;
  const answering = (status: number, body: unknown) =>
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(body === undefined ? "<html>" : JSON.stringify(body), { status }));

  it("sends the target and the reason to the reports route, and nothing that says who is reporting", async () => {
    const fetched = answering(201, { report: {} });
    expect(await sendReport(target, "Spam")).toEqual({ ok: true });
    const [route, sent] = fetched.mock.calls[0];
    expect(route).toBe("/api/v1/reports");
    expect(sent?.method).toBe("POST");
    expect(JSON.parse(sent?.body as string)).toEqual({ target, reason: "Spam" });
    expect(newReportSchema.safeParse(JSON.parse(sent?.body as string)).success).toBe(true);
  });

  it("treats the same report sent again as sent", async () => {
    answering(200, { report: {} });
    expect(await sendReport(target, "Spam")).toEqual({ ok: true });
  });

  it("gives the route's own line when it refuses", async () => {
    answering(409, { error: "You have 20 open reports, the most one account can have. This one wasn’t saved." });
    expect(await sendReport(target, "Spam")).toEqual({ ok: false, reason: "You have 20 open reports, the most one account can have. This one wasn’t saved." });
  });

  it("says the report did not send when there is no answer, or one with no line", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await sendReport(target, "Spam")).toEqual({ ok: false, reason: REPORT_NOT_SENT });
    answering(500, undefined);
    expect(await sendReport(target, "Spam")).toEqual({ ok: false, reason: REPORT_NOT_SENT });
    answering(400, {});
    expect(await sendReport(target, "Spam")).toEqual({ ok: false, reason: REPORT_NOT_SENT });
  });
});

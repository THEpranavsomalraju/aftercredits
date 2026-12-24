"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { Textarea } from "@/components/field";
import { REPORT_DETAILS_MAX_CHARS } from "@/lib/config";
import { reasonsFor, reportReason, sendReport } from "@/lib/reports/reasons";
import type { NewReport } from "@/lib/reports/wire";

type ReportWindowProps = {
  open: boolean;
  onClose: () => void;
  /** What is reported: a review by its id, or a person by username. */
  target: NewReport["target"];
  /** Who it is about, as the page names them: the writer of the review, or the person. */
  name: string;
};

/**
 * The window a report is made in: what is wrong, as one choice, and anything the person wants to add. It is
 * saved through POST /api/v1/reports, and an admin reads it. The person reported is never told.
 * Give it a new `key` each time it opens, so it starts empty.
 */
export function ReportWindow({ open, onClose, target, name }: ReportWindowProps) {
  const reasons = reasonsFor(target.type);
  const [chosen, setChosen] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [step, setStep] = useState<"asking" | "sending" | "sent">("asking");
  const [failed, setFailed] = useState<string | null>(null);
  const group = useId();
  const reason = reasons.find((one) => one.id === chosen);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!reason || step !== "asking") return;
    setStep("sending");
    setFailed(null);
    const sent = await sendReport(target, reportReason(reason, details));
    setFailed(sent.ok ? null : sent.reason);
    setStep(sent.ok ? "sent" : "asking");
  }

  const title = step === "sent" ? "Report sent" : target.type === "review" ? `Report ${name}’s review` : `Report ${name}`;

  return (
    <Dialog open={open} onClose={onClose} title={title} small>
      {step === "sent" ? (
        <>
          <p role="status" className="text-soft">
            {name} isn’t told.
          </p>
          <Button variant="quiet" onClick={onClose} className="mt-4">
            Done
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="mt-1 grid gap-3">
          <fieldset>
            <legend className="sr-only">What’s wrong</legend>
            <div className="grid">
              {reasons.map((one) => (
                <label key={one.id} className="flex min-h-11 cursor-pointer items-center gap-3 pointer-fine:min-h-[38px]">
                  <input
                    type="radio"
                    name={group}
                    value={one.id}
                    checked={chosen === one.id}
                    onChange={() => setChosen(one.id)}
                    disabled={step === "sending"}
                    required
                    className="size-4 shrink-0 cursor-pointer accent-ink"
                  />
                  {one.label}
                </label>
              ))}
            </div>
          </fieldset>
          <Textarea
            aria-label="More (optional)"
            placeholder="More (optional)"
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            maxLength={REPORT_DETAILS_MAX_CHARS}
            readOnly={step === "sending"}
            rows={3}
            className="min-h-[88px]!"
          />
          {failed && (
            <p role="alert" className="text-sm">
              {failed}
            </p>
          )}
          <div className="mt-1 flex flex-wrap gap-2">
            <Button type="submit" disabled={!reason || step === "sending"}>
              Report
            </Button>
            <Button variant="quiet" onClick={onClose} disabled={step === "sending"}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

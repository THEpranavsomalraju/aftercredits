"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { Textarea } from "@/components/field";
import { ask, NO_ANSWER, refusal } from "@/lib/api/ask";
import { APP_NAME, FEEDBACK_MAX_CHARS } from "@/lib/config";
import { feedbackAnswerSchema, FEEDBACK_KIND_LABELS, FEEDBACK_KINDS, pageOf, type FeedbackKind, type MyFeedback } from "@/lib/feedback/wire";

const NOT_SENT = "It didn’t send. Try again.";

/**
 * "Report a problem" among the links at the foot of every signed-in page (components/site-footer.tsx), and the window it opens: one box for what happened or
 * what the person would change, and which of the two it is, if they care to say. It is sent with the address of
 * the page they are on. The server knows who they are from the sign-in.
 */
export function ReportAProblem({ className }: { className: string }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const [step, setStep] = useState<"writing" | "sending">("writing");
  const [failed, setFailed] = useState<string | null>(null);
  /** The row the server saved, once it has. */
  const [sent, setSent] = useState<MyFeedback | null>(null);
  const fieldId = useId();
  const kindId = useId();

  function close() {
    setOpen(false);
    // The next time it opens it is empty again. A message half written stays until it is sent.
    if (sent) {
      setSent(null);
      setMessage("");
      setKind(null);
    }
    setFailed(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (message.trim() === "" || step === "sending") return;
    setStep("sending");
    setFailed(null);
    const answer = await ask("POST", "/api/v1/feedback", { body: { message, kind, page: pageOf(window.location) } });
    setStep("writing");
    if (!answer.answered) return setFailed(NO_ANSWER);
    const saved = feedbackAnswerSchema.safeParse(answer.body);
    if (!answer.ok || !saved.success) return setFailed(refusal(answer.body) ?? NOT_SENT);
    setSent(saved.data.feedback);
  }

  return (
    <>
      {/* Among the footer's links, and drawn as one of them. */}
      <button type="button" onClick={() => setOpen(true)} className={`cursor-pointer ${className}`}>
        Report a problem
      </button>
      <Dialog open={open} onClose={close} title={sent ? "Sent" : "Report a problem"}>
        {sent ? (
          // What the server kept, as text and nothing else.
          <p role="status" className="line-clamp-6 max-w-[52ch] whitespace-pre-line text-soft [overflow-wrap:anywhere]">
            {sent.message}
          </p>
        ) : (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-1.5">
              <label htmlFor={fieldId} className="text-sm font-semibold">
                What happened, or what you’d change
              </label>
              <Textarea
                id={fieldId}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                readOnly={step === "sending"}
                maxLength={FEEDBACK_MAX_CHARS}
                className="min-h-36!"
                required
              />
            </div>
            <div role="group" aria-labelledby={kindId} className="flex flex-wrap gap-2">
              <span id={kindId} className="sr-only">
                Which it is
              </span>
              {FEEDBACK_KINDS.map((one) => (
                <button
                  key={one}
                  type="button"
                  aria-pressed={kind === one}
                  // Pressing the chosen one again takes the choice back: it is never required.
                  onClick={() => setKind(kind === one ? null : one)}
                  disabled={step === "sending"}
                  // A little smaller on a phone, where the two would not fit one row.
                  className={`min-h-11 cursor-pointer rounded-button px-3 text-sm sm:min-h-10 max-[420px]:px-2.5 max-[420px]:text-[13px] max-[379px]:px-1.5 inset-ring transition-colors duration-150 ease-out disabled:pointer-events-none disabled:opacity-40 ${
                    kind === one ? "bg-line text-ink inset-ring-line" : "text-soft inset-ring-line hover:text-ink"
                  }`}
                >
                  {FEEDBACK_KIND_LABELS[one]}
                </button>
              ))}
            </div>
            <p className="max-w-[52ch] text-sm text-soft">
              {APP_NAME} is in beta. This goes to the people building it, with your username and this page’s address.
            </p>
            {failed && (
              <p role="alert" className="text-sm">
                {failed}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={message.trim() === "" || step === "sending"}>
                Send
              </Button>
              <Button variant="quiet" onClick={close} disabled={step === "sending"}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </>
  );
}

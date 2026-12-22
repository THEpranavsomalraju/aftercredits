import { formatRuntime, runtimeInWords } from "@/lib/format";

/** A film's runtime, short for the eye ("2h 44m") and in full for screen readers ("2 hours 44 minutes"). */
export function Runtime({ minutes }: { minutes: number }) {
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">
        {formatRuntime(minutes)}
      </span>
      <span className="sr-only">{runtimeInWords(minutes)}</span>
    </>
  );
}

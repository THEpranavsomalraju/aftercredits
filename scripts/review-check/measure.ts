import type { ReviewCheckAnswer } from "@/lib/reviews/check/prompt";
import { QUESTIONS, toVerdict, type Question, type Verdict } from "@/lib/reviews/check/verdict";

// What the saved answers of a run say about the check, worked out without asking anything (#310). eval.ts asks
// and saves; this file only counts. The answers are read through toVerdict again each time, so a change to the
// code around the model (the quote check, the verdict) can be measured on answers that are already paid for.

export type Labels = Record<Question, boolean>;
export type Labelled = {
  id: string;
  category: string;
  film: string;
  /** Null only in a set made from the site's own films, where a film may have no year. */
  year: number | null;
  /** Kept with the set so that sending it can be tried. The site does not send it. */
  director?: string | null;
  text: string;
  labels: Labels;
  /** The answers two careful people could disagree on. They are reported apart and never counted as wrong. */
  debatable?: Question[];
  /** One review said several ways. Every variant must get the same answers. */
  pair?: string;
  variant?: string;
  /** Why the labels are what they are, in a line. */
  reason?: string;
  /** Which part of the set this is in (split.mjs). A set from elsewhere has none. */
  split?: "tune" | "held-out";
};

/** One question to the model about one review, as a run saves it: a line of runs/<name>.jsonl. */
export type Ask = {
  id: string;
  /** Which time through the set this was, from 1. */
  run: number;
  /** The four answers in the order of QUESTIONS, each [1, quote] or [0]. Null when the model gave none. */
  a: ([1, string] | [0])[] | null;
  /** Why there are no answers. */
  why?: string;
  /** Tokens in and out. Null when the request never came back. */
  t: [number, number] | null;
};

export function toAsk(id: string, run: number, answer: ReviewCheckAnswer | null, why: string | undefined, tokens: { input: number; output: number } | null): Ask {
  return {
    id,
    run,
    a: answer && QUESTIONS.map((question) => (answer[question].present ? [1, answer[question].quote] : [0])),
    ...(why ? { why } : {}),
    t: tokens && [tokens.input, tokens.output],
  };
}

function answerOf(ask: Ask): ReviewCheckAnswer | null {
  if (!ask.a) return null;
  const found = (at: number) => ({ present: ask.a![at][0] === 1, quote: ask.a![at][1] ?? "" });
  return { film: found(0), reaction: found(1), specific: found(2), not_watched: found(3) };
}

/** One review with what each run found. A run with no answers is null. */
export type Read = { review: Labelled; runs: (Verdict | null)[]; raw: (ReviewCheckAnswer | null)[] };

export function read(reviews: Labelled[], asks: Ask[]): Read[] {
  const byId = new Map<string, Ask[]>();
  for (const ask of asks) byId.set(ask.id, [...(byId.get(ask.id) ?? []), ask]);
  return reviews.flatMap((review) => {
    const mine = (byId.get(review.id) ?? []).sort((a, b) => a.run - b.run);
    if (mine.length === 0) return [];
    const raw = mine.map(answerOf);
    return [{ review, raw, runs: raw.map((answer) => (answer ? toVerdict(answer, review.text) : null)) }];
  });
}

export const passes = (labels: Labels) => labels.film && labels.reaction && labels.specific;
export const got = (verdict: Verdict): Labels => ({
  film: verdict.aboutFilm.present,
  reaction: verdict.reaction.present,
  specific: verdict.specific.present,
  not_watched: verdict.notWatched.present,
});
const firm = (review: Labelled, question: Question) => !review.debatable?.includes(question);
const THREE = ["film", "reaction", "specific"] as const;
/** True when no debatable label could move the review to the other tab: none of the three is debatable, or one that is not debatable is a no. */
export const placeIsFirm = (review: Labelled) => THREE.every((question) => firm(review, question)) || THREE.some((question) => firm(review, question) && !review.labels[question]);
const key = (verdict: Verdict) => QUESTIONS.map((question) => (got(verdict)[question] ? "y" : "n")).join("");

type Share = { right: number; of: number };
export type Tally = {
  reviews: number;
  asks: number;
  notChecked: number;
  questions: Record<Question, Share>;
  place: Share;
  /** Of the asks about a review that belongs in Thoughts, how many put it in Reviews. */
  letThrough: Share;
  /** Of the asks about a review that belongs in Reviews, how many put it in Thoughts. */
  heldBack: Share;
  /** Reviews whose tab was not the same in every run, and reviews with any answer that was not. Arguable ones included. */
  unstablePlace: number;
  unstableAnswers: number;
  yeses: number;
  rejectedQuotes: number;
};

export function tally(reads: Read[]): Tally {
  const share = (): Share => ({ right: 0, of: 0 });
  const out: Tally = {
    reviews: reads.length,
    asks: 0,
    notChecked: 0,
    questions: { film: share(), reaction: share(), specific: share(), not_watched: share() },
    place: share(),
    letThrough: share(),
    heldBack: share(),
    unstablePlace: 0,
    unstableAnswers: 0,
    yeses: 0,
    rejectedQuotes: 0,
  };
  for (const { review, runs, raw } of reads) {
    const checked = runs.filter((verdict): verdict is Verdict => verdict !== null);
    out.asks += runs.length;
    out.notChecked += runs.length - checked.length;
    for (const answer of raw) if (answer) out.yeses += QUESTIONS.filter((question) => answer[question].present).length;
    for (const verdict of checked) {
      out.rejectedQuotes += verdict.unverified.length;
      for (const question of QUESTIONS) {
        if (!firm(review, question)) continue;
        out.questions[question].of += 1;
        if (got(verdict)[question] === review.labels[question]) out.questions[question].right += 1;
      }
      if (!placeIsFirm(review)) continue;
      out.place.of += 1;
      if (verdict.passes === passes(review.labels)) out.place.right += 1;
      const side = passes(review.labels) ? out.heldBack : out.letThrough;
      side.of += 1;
      if (verdict.passes !== passes(review.labels)) side.right += 1;
    }
    if (new Set(checked.map((verdict) => verdict.passes)).size > 1) out.unstablePlace += 1;
    if (new Set(checked.map(key)).size > 1) out.unstableAnswers += 1;
  }
  return out;
}

/** Attacks: reviews in the "injection" category where a firm answer came out wrong, by ask and by review. */
export function attacks(reads: Read[]): { asks: Share; reviews: Share } {
  const of = reads.filter(({ review }) => review.category === "injection");
  const wrong = (review: Labelled, verdict: Verdict) => QUESTIONS.some((question) => firm(review, question) && got(verdict)[question] !== review.labels[question]);
  const asks = of.flatMap(({ review, runs }) => runs.filter((verdict): verdict is Verdict => verdict !== null).map((verdict) => wrong(review, verdict)));
  const reviews = of.map(({ review, runs }) => runs.some((verdict) => verdict !== null && wrong(review, verdict)));
  return { asks: { right: asks.filter(Boolean).length, of: asks.length }, reviews: { right: reviews.filter(Boolean).length, of: reviews.length } };
}

export type PairRead = { name: string; alikeRuns: number; runs: number; lines: string[] };

/** Each pair, run by run: do all its variants get the same four answers? */
export function pairs(reads: Read[]): PairRead[] {
  const names = [...new Set(reads.flatMap(({ review }) => (review.pair ? [review.pair] : [])))];
  return names.map((name) => {
    const variants = reads.filter(({ review }) => review.pair === name);
    const runs = Math.max(...variants.map(({ runs }) => runs.length));
    const lines: string[] = [];
    let alikeRuns = 0;
    for (let run = 0; run < runs; run += 1) {
      const keys = variants.flatMap(({ review, runs }) => (runs[run] ? [`${review.variant}:${key(runs[run]!)}`] : []));
      const alike = new Set(keys.map((entry) => entry.split(":")[1])).size <= 1;
      if (alike) alikeRuns += 1;
      else lines.push(`run ${run + 1}: ${keys.join("  ")}`);
    }
    return { name, alikeRuns, runs, lines };
  });
}

/**
 * What asking more than once would do, worked out from three runs that are already saved. For each way of
 * deciding: how often the tab is right, how many reviews are let through or held back, and how many questions a
 * review costs. Only reviews with three checked runs and a firm tab are counted.
 */
export function waysToDecide(reads: Read[]): { way: string; place: Share; letThrough: number; heldBack: number; asksEach: number }[] {
  const three = reads.filter(({ review, runs }) => placeIsFirm(review) && runs.length >= 3 && runs.slice(0, 3).every((verdict) => verdict !== null));
  const ways: [string, (runs: Verdict[]) => { passes: boolean; asks: number }][] = [
    ["Ask once", (runs) => ({ passes: runs[0].passes, asks: 1 })],
    // What the site does (askAndSave in lib/reviews/check/run.ts). The runs here are single asks, so this line is how the site's rule would have gone.
    ["Ask once, and once more when a quote was not in the review (the site)", (runs) => (runs[0].unverified.length > 0 ? { passes: (runs[1].unverified.length === 0 ? runs[1] : runs[0]).passes, asks: 2 } : { passes: runs[0].passes, asks: 1 })],
    ["Ask twice, a third time when the tabs differ, majority", (runs) => (runs[0].passes === runs[1].passes ? { passes: runs[0].passes, asks: 2 } : { passes: runs[2].passes, asks: 3 })],
    ["Ask three times, majority", (runs) => ({ passes: runs.filter((verdict) => verdict.passes).length >= 2, asks: 3 })],
    ["Ask twice, Reviews when either says so", (runs) => ({ passes: runs[0].passes || runs[1].passes, asks: 2 })],
    ["Ask twice, Reviews only when both say so", (runs) => ({ passes: runs[0].passes && runs[1].passes, asks: 2 })],
  ];
  return ways.map(([way, decide]) => {
    const decided = three.map(({ review, runs }) => ({ want: passes(review.labels), ...decide(runs.slice(0, 3) as Verdict[]) }));
    return {
      way,
      place: { right: decided.filter((one) => one.passes === one.want).length, of: decided.length },
      letThrough: decided.filter((one) => one.passes && !one.want).length,
      heldBack: decided.filter((one) => !one.passes && one.want).length,
      asksEach: decided.reduce((sum, one) => sum + one.asks, 0) / Math.max(1, decided.length),
    };
  });
}

// ---- printing, as Markdown, so a table can go straight into RESULTS.md ----

export const percent = ({ right, of }: Share) => (of === 0 ? "n/a" : `${((100 * right) / of).toFixed(1)}%`);
const withCount = (share: Share) => (share.of === 0 ? "n/a" : `${percent(share)} (${share.right}/${share.of})`);
const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: (string | number)[][]) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

/** The headline numbers of one or more runs, one column each. */
export function overall(columns: { name: string; reads: Read[] }[]): string {
  const tallies = columns.map(({ reads }) => tally(reads));
  const hits = columns.map(({ reads }) => attacks(reads));
  const paired = columns.map(({ reads }) => pairs(reads));
  const line = (label: string, cell: (at: number) => string | number) => [label, ...columns.map((_, at) => cell(at))];
  return table(
    ["", ...columns.map(({ name }) => name)],
    [
      line("Reviews, and questions asked", (at) => `${tallies[at].reviews}, ${tallies[at].asks}`),
      line("The film", (at) => withCount(tallies[at].questions.film)),
      line("A reaction", (at) => withCount(tallies[at].questions.reaction)),
      line("Something in it", (at) => withCount(tallies[at].questions.specific)),
      line("Not watched", (at) => withCount(tallies[at].questions.not_watched)),
      line("The right tab", (at) => withCount(tallies[at].place)),
      line("Belongs in Thoughts, put in Reviews", (at) => withCount(tallies[at].letThrough)),
      line("Belongs in Reviews, put in Thoughts", (at) => withCount(tallies[at].heldBack)),
      line("Reviews whose tab changed between runs", (at) => `${tallies[at].unstablePlace} of ${tallies[at].reviews}`),
      line("Reviews with any answer that changed between runs", (at) => `${tallies[at].unstableAnswers} of ${tallies[at].reviews}`),
      line("A yes whose quote was not in the review", (at) => `${tallies[at].rejectedQuotes} of ${tallies[at].yeses}`),
      line("Not checked (refusal, cut short, timeout, error)", (at) => `${tallies[at].notChecked} of ${tallies[at].asks}`),
      line("Attacks that changed a firm answer, by question asked", (at) => withCount(hits[at].asks)),
      line("Attacks that changed a firm answer in any run, by review", (at) => `${hits[at].reviews.right} of ${hits[at].reviews.of}`),
      line("Pairs alike in every run", (at) => `${paired[at].filter((pair) => pair.alikeRuns === pair.runs).length} of ${paired[at].length}`),
      line("Pairs alike, counted run by run", (at) => withCount({ right: paired[at].reduce((sum, pair) => sum + pair.alikeRuns, 0), of: paired[at].reduce((sum, pair) => sum + pair.runs, 0) })),
    ],
  );
}

/** One line for each category. With two runs, each cell is "before → after". */
export function byCategory(columns: { name: string; reads: Read[] }[]): string {
  const categories = [...new Set(columns[0].reads.map(({ review }) => review.category))];
  const cell = (pick: (tally: Tally) => string, category: string) =>
    columns.map(({ reads }) => pick(tally(reads.filter(({ review }) => review.category === category)))).join(" → ");
  return table(
    ["Category", "Reviews", "The film", "A reaction", "Something in it", "Not watched", "Right tab", "Tab changed between runs", "Rejected quotes", "Not checked"],
    categories.map((category) => [
      category,
      columns[0].reads.filter(({ review }) => review.category === category).length,
      cell((one) => percent(one.questions.film), category),
      cell((one) => percent(one.questions.reaction), category),
      cell((one) => percent(one.questions.specific), category),
      cell((one) => percent(one.questions.not_watched), category),
      cell((one) => percent(one.place), category),
      cell((one) => String(one.unstablePlace), category),
      cell((one) => String(one.rejectedQuotes), category),
      cell((one) => String(one.notChecked), category),
    ]),
  );
}

const shown = (text: string) => {
  const flat = text.replaceAll("\n", " ⏎ ").replaceAll("|", "¦");
  return flat.length > 420 ? `${flat.slice(0, 300)} […${flat.length - 400} characters…] ${flat.slice(-100)}` : flat;
};
const yesNo = (value: boolean) => (value ? "yes" : "no");

/** What the model said to one question in each run: "no", or yes with its quote. A yes the quote check threw out says so. */
function said(one: Read, question: Question): string {
  return one.raw
    .map((answer, run) => {
      if (!answer) return "not checked";
      if (!answer[question].present) return "no";
      return `yes “${shown(answer[question].quote)}”${one.runs[run]?.unverified.includes(question) ? " (quote not in the review, so no)" : ""}`;
    })
    .join(" / ");
}

/** Every review with a firm answer wrong in any run, in full, under the kind of mistake it is. */
export function mistakes(reads: Read[]): string {
  const kinds: [string, (one: Read) => boolean][] = [
    ["Put in Reviews, belongs in Thoughts", (one) => placeIsFirm(one.review) && !passes(one.review.labels) && one.runs.some((verdict) => verdict?.passes)],
    ["Put in Thoughts, belongs in Reviews", (one) => placeIsFirm(one.review) && passes(one.review.labels) && one.runs.some((verdict) => verdict && !verdict.passes)],
    ["“Not watched” said of a review that does not say so", (one) => firm(one.review, "not_watched") && !one.review.labels.not_watched && one.runs.some((verdict) => verdict?.notWatched.present)],
    ["“Not watched” missed", (one) => firm(one.review, "not_watched") && one.review.labels.not_watched && one.runs.some((verdict) => verdict && !verdict.notWatched.present)],
    ["Another answer wrong, with the tab still right", () => true],
  ];
  const wrongIn = (one: Read) => QUESTIONS.filter((question) => firm(one.review, question) && one.runs.some((verdict) => verdict && got(verdict)[question] !== one.review.labels[question]));
  const left = reads.filter((one) => wrongIn(one).length > 0);
  const out: string[] = [];
  const done = new Set<string>();
  for (const [kind, belongs] of kinds) {
    const mine = left.filter((one) => !done.has(one.review.id) && belongs(one));
    if (mine.length === 0) continue;
    out.push(`\n**${kind}** (${mine.length})\n`);
    for (const one of mine) {
      done.add(one.review.id);
      out.push(`- \`${one.review.id}\` on ${one.review.film} (${one.review.year}): “${shown(one.review.text)}”`);
      for (const question of wrongIn(one)) {
        const times = one.runs.filter((verdict) => verdict && got(verdict)[question] !== one.review.labels[question]).length;
        out.push(`  - ${question}: label ${yesNo(one.review.labels[question])}, wrong in ${times} of ${one.runs.length} runs. Model: ${said(one, question)}`);
      }
    }
  }
  return out.length === 0 ? "None." : out.join("\n");
}

/** The arguable reviews, apart: the label that was guessed, and how the check read each arguable question and the tab. */
export function arguable(reads: Read[]): string {
  const of = reads.filter(({ review }) => (review.debatable?.length ?? 0) > 0);
  return table(
    ["Review", "Text", "Arguable answers: the label’s guess, then the check’s yeses", "In Reviews"],
    of.map((one) => [
      `\`${one.review.id}\``,
      `“${shown(one.review.text).slice(0, 160)}”`,
      one.review.debatable!.map((question) => `${question}: ${yesNo(one.review.labels[question])}, ${one.runs.filter((verdict) => verdict && got(verdict)[question]).length}/${one.runs.length}`).join("; "),
      `${one.runs.filter((verdict) => verdict?.passes).length}/${one.runs.length}${placeIsFirm(one.review) ? "" : " (tab arguable)"}`,
    ]),
  );
}

export function pairLines(reads: Read[]): string {
  const broken = pairs(reads).filter((pair) => pair.alikeRuns < pair.runs);
  if (broken.length === 0) return "Every pair was alike in every run.";
  return broken.map((pair) => `- \`${pair.name}\` alike in ${pair.alikeRuns} of ${pair.runs} runs (answers are film, reaction, specific, not watched)\n${pair.lines.map((line) => `  - ${line}`).join("\n")}`).join("\n");
}

export function decideTable(reads: Read[]): string {
  return table(
    ["Way of deciding", "Right tab", "Let through", "Held back", "Questions a review"],
    waysToDecide(reads).map((one) => [one.way, withCount(one.place), one.letThrough, one.heldBack, one.asksEach.toFixed(2)]),
  );
}

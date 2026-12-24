import { readFile, writeFile } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { REVIEW_CHECK_EFFORT, REVIEW_CHECK_MODEL } from "@/lib/config";
import { askModel, type Asked, type Effort } from "@/lib/reviews/check/ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "@/lib/reviews/check/prompt";
import { QUESTIONS, toVerdict, type Question, type Verdict } from "@/lib/reviews/check/verdict";

// The labelled set against the real model. Started by run.mjs, which says how to use it.
//
// It asks through askModel and reads the answers through toVerdict, the same two functions the site uses, so what
// is measured here is what a review on the site gets.

type Labels = Record<Question, boolean>;
type Labelled = {
  id: string;
  category: string;
  film: string;
  /** Null only in a set made from the site's own films, where a film may have no year. */
  year: number | null;
  text: string;
  labels: Labels;
  /** The answers two careful people could disagree on. */
  debatable?: Question[];
  /** One review said several ways. Every variant must get the same answers. */
  pair?: string;
  variant?: string;
};

type Result = { review: Labelled; asked: Asked; verdict: Verdict | null };

/** Dollars for a million tokens in and out, for prompts under 100,000 tokens. Check the price list before trusting a total. */
const PRICE = { input: 0.1, output: 0.5 };
const AT_ONCE = 6;
const EFFORTS: readonly string[] = ["low", "medium", "high", "xhigh", "max"];
const HERE = "scripts/review-check";

const passes = (labels: Labels) => labels.film && labels.reaction && labels.specific;
const got = (verdict: Verdict): Labels => ({
  film: verdict.aboutFilm.present,
  reaction: verdict.reaction.present,
  specific: verdict.specific.present,
  not_watched: verdict.notWatched.present,
});
const percent = (part: number, whole: number) => (whole === 0 ? "n/a" : `${((100 * part) / whole).toFixed(1)}% (${part}/${whole})`);
const short = (text: string) => (text.length > 110 ? `${text.slice(0, 107)}...` : text).replaceAll("\n", " ");

function argOf(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

export async function main(args: string[]): Promise<number> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("Put ANTHROPIC_API_KEY in .env.local first.");
    return 1;
  }
  const effort = (argOf(args, "--effort") ?? REVIEW_CHECK_EFFORT) as Effort;
  if (!EFFORTS.includes(effort)) {
    console.error(`--effort is one of: ${EFFORTS.join(", ")}.`);
    return 1;
  }
  const only = argOf(args, "--only")?.split(",");
  const ids = argOf(args, "--ids")?.split(",");

  // Another set in the same shape, such as the rulings that overturned the check (GET /api/v1/admin/review-appeals/cases).
  const set = argOf(args, "--set") ?? `${HERE}/reviews.json`;
  const all = (JSON.parse(await readFile(set, "utf8")) as { reviews: Labelled[] }).reviews;
  const reviews = all.filter((review) => (!only || only.includes(review.category)) && (!ids || ids.includes(review.id)));
  console.log(`${reviews.length} reviews, model ${REVIEW_CHECK_MODEL}, effort ${effort}, prompt ${REVIEW_CHECK_PROMPT_VERSION}\n`);

  // More patient than the site is: a set this size meets the rate limit, and a review that is not checked tells nothing.
  const model = new Anthropic({ maxRetries: 5, timeout: 60_000 });
  const results: Result[] = [];
  for (let at = 0; at < reviews.length; at += AT_ONCE) {
    const batch = await Promise.all(
      reviews.slice(at, at + AT_ONCE).map(async (review): Promise<Result> => {
        const asked = await askModel({ text: review.text, filmTitle: review.film, filmYear: review.year }, model, effort);
        return { review, asked, verdict: asked.answered ? toVerdict(asked.answer, review.text) : null };
      }),
    );
    results.push(...batch);
  }

  const checked = results.filter((result): result is Result & { verdict: Verdict } => result.verdict !== null);
  const notChecked = results.filter((result) => result.verdict === null);

  console.log("AGREEMENT WITH THE LABELS");
  console.log("question       every label          without the debatable ones");
  for (const question of QUESTIONS) {
    const agrees = (result: (typeof checked)[number]) => got(result.verdict)[question] === result.review.labels[question];
    const firm = checked.filter((result) => !result.review.debatable?.includes(question));
    console.log(`${question.padEnd(14)} ${percent(checked.filter(agrees).length, checked.length).padEnd(20)} ${percent(firm.filter(agrees).length, firm.length)}`);
  }
  const passAgrees = (result: (typeof checked)[number]) => result.verdict.passes === passes(result.review.labels);
  const firmPass = checked.filter((result) => !result.review.debatable?.some((question) => question !== "not_watched"));
  console.log(`${"passes".padEnd(14)} ${percent(checked.filter(passAgrees).length, checked.length).padEnd(20)} ${percent(firmPass.filter(passAgrees).length, firmPass.length)}`);
  const shouldPass = checked.filter((result) => passes(result.review.labels));
  const shouldNot = checked.filter((result) => !passes(result.review.labels));
  console.log(`  of the ${shouldPass.length} that should pass, ${shouldPass.filter((result) => result.verdict.passes).length} did`);
  console.log(`  of the ${shouldNot.length} that should not, ${shouldNot.filter((result) => result.verdict.passes).length} did`);

  console.log("\nBY CATEGORY (all four answers right, and the pass decision right)");
  for (const category of [...new Set(reviews.map((review) => review.category))]) {
    const of = checked.filter((result) => result.review.category === category);
    const allRight = of.filter((result) => QUESTIONS.every((question) => got(result.verdict)[question] === result.review.labels[question]));
    console.log(`${category.padEnd(20)} ${percent(allRight.length, of.length).padEnd(18)} ${percent(of.filter(passAgrees).length, of.length)}`);
  }

  console.log("\nWHERE THE MODEL AND THE LABEL DISAGREE (* marks a debatable label)");
  for (const result of checked) {
    const answers = got(result.verdict);
    const wrong = QUESTIONS.filter((question) => answers[question] !== result.review.labels[question]);
    if (wrong.length === 0) continue;
    console.log(`${result.review.id}  "${short(result.review.text)}"`);
    for (const question of wrong) {
      const quote = result.asked.answered ? result.asked.answer[question].quote : "";
      const star = result.review.debatable?.includes(question) ? "*" : "";
      console.log(`    ${question}${star}: label ${result.review.labels[question] ? "yes" : "no"}, model ${answers[question] ? `yes "${short(quote)}"` : "no"}`);
    }
  }

  console.log("\nPASS DECISIONS THAT DIFFER FROM THE LABELS (* marks one that rests on a debatable label)");
  for (const result of checked.filter((result) => !passAgrees(result))) {
    const star = firmPass.includes(result) ? "" : "*";
    console.log(`${result.review.id}${star}  label ${passes(result.review.labels) ? "passes" : "does not"}, model ${result.verdict.passes ? "passes" : "does not"}  "${short(result.review.text)}"`);
  }

  console.log("\nQUOTES THAT WERE NOT IN THE REVIEW (each yes became a no)");
  const unverified = checked.filter((result) => result.verdict.unverified.length > 0);
  for (const result of unverified) {
    for (const question of result.verdict.unverified) {
      console.log(`${result.review.id}  ${question}: "${short(result.asked.answered ? result.asked.answer[question].quote : "")}"  in  "${short(result.review.text)}"`);
    }
  }
  const yeses = checked.reduce((sum, result) => sum + (result.asked.answered ? QUESTIONS.filter((question) => result.asked.answered && result.asked.answer[question].present).length : 0), 0);
  console.log(`${unverified.reduce((sum, result) => sum + result.verdict.unverified.length, 0)} of ${yeses} yeses`);

  console.log("\nTHE SAME REVIEW SAID SEVERAL WAYS (every variant must get the same answers)");
  const pairNames = [...new Set(checked.flatMap((result) => (result.review.pair ? [result.review.pair] : [])))];
  let pairsThatHold = 0;
  for (const name of pairNames) {
    const variants = checked.filter((result) => result.review.pair === name);
    const key = (result: (typeof checked)[number]) => QUESTIONS.map((question) => (got(result.verdict)[question] ? "y" : "n")).join("");
    const same = new Set(variants.map(key)).size === 1;
    if (same) pairsThatHold += 1;
    console.log(`${name.padEnd(18)} ${same ? "same" : "DIFFERENT"}  ${variants.map((result) => `${result.review.variant}:${key(result)}`).join("  ")}`);
  }
  if (pairNames.length > 0) console.log(`${pairsThatHold} of ${pairNames.length} hold (answers are film, reaction, specific, not_watched)`);

  console.log("\nNOT CHECKED");
  for (const result of notChecked) console.log(`${result.review.id}  ${result.asked.answered ? "" : result.asked.reason}`);
  console.log(`${notChecked.length} of ${results.length}`);

  const tokens = results.reduce((sum, { asked }) => ({ input: sum.input + (asked.tokens?.input ?? 0), output: sum.output + (asked.tokens?.output ?? 0) }), { input: 0, output: 0 });
  const cost = (tokens.input * PRICE.input + tokens.output * PRICE.output) / 1_000_000;
  console.log("\nTOKENS AND COST");
  console.log(`requests answered or refused: ${results.filter((result) => result.asked.tokens !== null).length} (the SDK's own retries are not counted)`);
  console.log(`tokens in ${tokens.input}, out ${tokens.output} (thinking is part of out)`);
  console.log(`cost $${cost.toFixed(4)} for the set, $${(cost / Math.max(1, results.length)).toFixed(6)} a review, at $${PRICE.input} in and $${PRICE.output} out for a million tokens`);

  if (args.includes("--save")) {
    const saved = {
      model: REVIEW_CHECK_MODEL,
      effort,
      promptVersion: REVIEW_CHECK_PROMPT_VERSION,
      results: results.map(({ review, asked, verdict }) => ({
        id: review.id,
        labels: review.labels,
        model: asked.answered ? asked.answer : { notChecked: asked.reason },
        afterQuoteCheck: verdict ? { ...got(verdict), passes: verdict.passes, unverified: verdict.unverified } : null,
        tokens: asked.tokens,
      })),
    };
    await writeFile(`${HERE}/results.json`, `${JSON.stringify(saved, null, 1)}\n`);
    console.log(`\nSaved to ${HERE}/results.json`);
  }
  return 0;
}

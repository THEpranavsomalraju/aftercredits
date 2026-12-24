import { appendFile, mkdir, readdir, readFile } from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { REVIEW_CHECK_EFFORT, REVIEW_CHECK_MODEL } from "@/lib/config";
import { askModel, type Effort } from "@/lib/reviews/check/ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "@/lib/reviews/check/prompt";
import { arguable, byCategory, decideTable, mistakes, overall, pairLines, read, toAsk, type Ask, type Labelled } from "./measure";

// The labelled set against the real model. Started by run.mjs, which says how to use it.
//
// It asks through askModel and reads the answers through toVerdict (in measure.ts), the same two functions the
// site uses, so what is measured here is what a review on the site gets.

/** Dollars for a million tokens in and out, for prompts under 100,000 tokens. Check the price list before trusting a total. */
const PRICE = { input: 0.1, output: 0.5 };
/** Questions in flight at once. The SDK waits and tries again by itself when the API says to slow down. */
const AT_ONCE = 8;
/** The most one start of this script may spend, by a guess made before it asks anything. Raise it with --cap. */
const CAP_DOLLARS = 1;
const EFFORTS: readonly string[] = ["low", "medium", "high", "xhigh", "max"];
const HERE = "scripts/review-check";
const RUNS = `${HERE}/runs`;

const dollars = (asks: Ask[]) => asks.reduce((sum, ask) => sum + (ask.t ? ask.t[0] * PRICE.input + ask.t[1] * PRICE.output : 0), 0) / 1_000_000;

function argOf(args: string[], name: string): string | undefined {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
}

async function saved(name: string): Promise<Ask[]> {
  try {
    const text = await readFile(`${RUNS}/${name}.jsonl`, "utf8");
    return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Ask);
  } catch {
    return [];
  }
}

/** Every dollar the saved runs cost, printed at each start so the spending is never out of sight. */
async function spentSoFar(): Promise<{ asks: number; dollars: number }> {
  let names: string[] = [];
  try {
    names = (await readdir(RUNS)).filter((name) => name.endsWith(".jsonl"));
  } catch {
    // No run has been saved yet.
  }
  const all = (await Promise.all(names.map((name) => saved(name.replace(/\.jsonl$/, ""))))).flat();
  return { asks: all.filter((ask) => ask.t).length, dollars: dollars(all) };
}

function chosen(all: Labelled[], args: string[]): Labelled[] {
  const only = argOf(args, "--only")?.split(",");
  const ids = argOf(args, "--ids")?.split(",");
  const split = argOf(args, "--split");
  return all.filter((review) => (!only || only.includes(review.category)) && (!ids || ids.includes(review.id)) && (!split || split === "all" || review.split === split));
}

function report(reviews: Labelled[], columns: { name: string; asks: Ask[] }[], details: boolean): void {
  const reads = columns.map(({ name, asks }) => ({ name, reads: read(reviews, asks) }));
  console.log(`\n## The numbers\n\n${overall(reads)}`);
  console.log(`\n## By category${reads.length > 1 ? " (each cell is one column, then the next)" : ""}\n\n${byCategory(reads)}`);
  for (const { name, reads: mine } of reads) {
    console.log(`\n## Asking more than once: ${name}\n\n${decideTable(mine)}`);
    console.log(`\n## Pairs that were not alike: ${name}\n\n${pairLines(mine)}`);
    if (!details) continue;
    console.log(`\n## Wrong answers: ${name}\n${mistakes(mine)}`);
    console.log(`\n## Arguable reviews: ${name}\n\n${arguable(mine)}`);
  }
}

export async function main(args: string[]): Promise<number> {
  // Another set in the same shape, such as the rulings that overturned the check (GET /api/v1/admin/review-appeals/cases).
  const set = argOf(args, "--set") ?? `${HERE}/reviews.json`;
  const all = (JSON.parse(await readFile(set, "utf8")) as { reviews: Labelled[] }).reviews;
  const reviews = chosen(all, args);
  const details = args.includes("--details");

  // Reading saved runs again asks nothing and needs no key.
  const names = argOf(args, "--report")?.split(",");
  if (names) {
    report(reviews, await Promise.all(names.map(async (name) => ({ name, asks: await saved(name) }))), details);
    return 0;
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("Put ANTHROPIC_API_KEY in .env.local first.");
    return 1;
  }
  const effort = (argOf(args, "--effort") ?? REVIEW_CHECK_EFFORT) as Effort;
  if (!EFFORTS.includes(effort)) {
    console.error(`--effort is one of: ${EFFORTS.join(", ")}.`);
    return 1;
  }
  const runs = Number(argOf(args, "--runs") ?? 1);
  const name = argOf(args, "--save") ?? `run-${new Date().toISOString().replaceAll(/[:.]/g, "-")}`;
  const cap = Number(argOf(args, "--cap") ?? CAP_DOLLARS);

  // A run that stopped half way goes on where it stopped: what is saved with answers is not asked again.
  const before = await saved(name);
  const have = new Set(before.filter((ask) => ask.a).map((ask) => `${ask.id} ${ask.run}`));
  const todo = Array.from({ length: runs }, (_, at) => at + 1).flatMap((run) => reviews.filter((review) => !have.has(`${review.id} ${run}`)).map((review) => ({ review, run })));
  const spent = await spentSoFar();
  console.log(`${reviews.length} reviews, ${runs} run(s), ${todo.length} questions to ask, model ${REVIEW_CHECK_MODEL}, effort ${effort}, prompt ${REVIEW_CHECK_PROMPT_VERSION}`);
  console.log(`The runs saved in ${RUNS} cost $${spent.dollars.toFixed(4)} over ${spent.asks} questions. This start may spend $${cap.toFixed(2)}.`);
  // A guess a little above what a question has cost, so a long set does not pass the cap.
  if (todo.length * 0.0005 > cap) {
    console.error("This run could pass the cap. Nothing was asked. Raise --cap if the spending is agreed.");
    return 1;
  }

  // --director is a trial of something the site does not do: the director's name after the title and year. The
  // site's own message has no place for it (reviewCheckMessage), so the trial writes all three into the title.
  const withDirector = args.includes("--director");
  const film = (review: Labelled) =>
    withDirector && review.director && review.year !== null
      ? { text: review.text, filmTitle: `${review.film} (${review.year}), directed by ${review.director}`, filmYear: null }
      : { text: review.text, filmTitle: review.film, filmYear: review.year };

  await mkdir(RUNS, { recursive: true });
  // More patient than the site is: a set this size meets the rate limit, and a review that is not checked tells nothing.
  const model = new Anthropic({ maxRetries: 6, timeout: 60_000 });
  const fresh: Ask[] = [];
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { review, run } = todo[next++];
      const asked = await askModel(film(review), model, effort);
      const ask = toAsk(review.id, run, asked.answered ? asked.answer : null, asked.answered ? undefined : asked.reason, asked.tokens);
      fresh.push(ask);
      await appendFile(`${RUNS}/${name}.jsonl`, `${JSON.stringify(ask)}\n`);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));

  // The last line saved for a question is the one that counts, so a question asked again replaces its failure.
  const latest = new Map<string, Ask>();
  for (const ask of [...before, ...fresh]) latest.set(`${ask.id} ${ask.run}`, ask);
  report(reviews, [{ name, asks: [...latest.values()] }], details);

  const tokens = fresh.reduce((sum, ask) => ({ input: sum.input + (ask.t?.[0] ?? 0), output: sum.output + (ask.t?.[1] ?? 0) }), { input: 0, output: 0 });
  const cost = dollars(fresh);
  const total = await spentSoFar();
  console.log("\n## Tokens and cost\n");
  console.log(`Questions answered or refused in this run: ${fresh.filter((ask) => ask.t).length} (the SDK's own retries are not counted).`);
  console.log(`Tokens in ${tokens.input}, out ${tokens.output} (thinking is part of out).`);
  console.log(`Cost $${cost.toFixed(4)}, $${(cost / Math.max(1, fresh.length)).toFixed(6)} a question, at $${PRICE.input} in and $${PRICE.output} out for a million tokens.`);
  console.log(`All runs saved in ${RUNS}: $${total.dollars.toFixed(4)} over ${total.asks} questions.`);
  console.log(`Saved to ${RUNS}/${name}.jsonl`);
  return 0;
}

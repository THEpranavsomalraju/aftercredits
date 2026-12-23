import { describe, expect, it } from "vitest";
import { REVIEW_MIN_CHARS } from "@/lib/config";
import { myTasteStory } from "@/lib/taste/mine";
import { addLogs, countFilms, rewatchIds, type LogToAdd, type MyLog } from "./mine";
import { orderLogs } from "./shown";
import { toCatalogue } from "./view";

// A long history: ten thousand logs, the size of a person who has logged a film a day for
// decades. Every film and review is made up. Each step should take a few milliseconds. The bound
// is far above that, so a slow machine does not fail the test, and a step that has become
// quadratic still does.
const LOGS = 10_000;
const FILMS = 7_000;
const BOUND_MS = 1500;
const NOW = "2026-12-22T10:00:00.000Z";

const REVIEW = "The second hour is the one I would keep. ".repeat(REVIEW_MIN_CHARS).slice(0, REVIEW_MIN_CHARS * 3);

/** One made-up log on its way in: film `n % FILMS`, on its own day, so later ones are rewatches. */
function incoming(n: number): LogToAdd {
  const film = n % FILMS;
  const day = new Date(Date.UTC(1999, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);
  return {
    film: { filmId: `tmdb-${film + 1}`, tmdbId: film + 1, title: `Film ${film + 1}`, year: 1930 + (film % 95), poster: `https://image.tmdb.org/t/p/w500/${film + 1}.jpg` },
    watchedOn: day,
    ...(n % 3 !== 0 && { rating: ((n % 10) + 1) / 2 }),
    text: n % 8 === 0 ? REVIEW : "",
    ...(n % 8 === 0 && { unpublished: true as const }),
    ...(n % 20 === 0 && { tags: ["cinema", `year ${1999 + Math.floor(n / 365)}`] }),
  };
}

/** How long `work` takes, in milliseconds, and what it gave. */
function timed<Result>(work: () => Result): { ms: number; result: Result } {
  const start = performance.now();
  const result = work();
  return { ms: performance.now() - start, result };
}

function newIds() {
  let n = 0;
  return () => `log-${++n}`;
}

describe("a history of 10,000 logs", () => {
  const file = Array.from({ length: LOGS }, (_, n) => incoming(n));
  const timings: Record<string, number> = {};
  let logs: MyLog[] = [];

  it("is added by addLogs well under a second", () => {
    const { ms, result } = timed(() => addLogs([], file, "first", NOW, newIds()));
    timings["addLogs, 10,000 into an empty log"] = ms;
    logs = result.logs;

    expect(result.added).toHaveLength(LOGS);
    expect(result).toMatchObject({ alreadyHere: 0, noRoom: 0, before: [] });
    expect(countFilms(logs)).toBe(FILMS);
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it("is brought again by addLogs, adding nothing, well under a second", () => {
    const { ms, result } = timed(() => addLogs(logs, file, "second", NOW, newIds()));
    timings["addLogs, the same 10,000 again"] = ms;

    expect(result.logs).toBe(logs);
    expect(result).toMatchObject({ added: [], alreadyHere: LOGS });
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it("is ordered by orderLogs, by watch date and by rating, well under a second", () => {
    const byDate = timed(() => orderLogs(logs, "watched"));
    const byRating = timed(() => orderLogs(logs, "rating"));
    timings["orderLogs by watch date"] = byDate.ms;
    timings["orderLogs by rating"] = byRating.ms;

    expect(byDate.result).toHaveLength(LOGS);
    expect(byDate.result[0].watchedOn! > byDate.result[LOGS - 1].watchedOn!).toBe(true);
    expect(byRating.result[0].rating).toBe(5);
    expect(byDate.ms).toBeLessThan(BOUND_MS);
    expect(byRating.ms).toBeLessThan(BOUND_MS);
  });

  it("has its rewatches found by rewatchIds well under a second", () => {
    const { ms, result } = timed(() => rewatchIds(logs));
    timings["rewatchIds"] = ms;

    expect(result.size).toBe(LOGS - FILMS);
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it("is told as a taste story by myTasteStory well under a second", () => {
    const { ms, result } = timed(() => myTasteStory(logs, toCatalogue([], true)));
    timings["myTasteStory"] = ms;

    expect(result?.filmCount).toBe(FILMS);
    expect(ms).toBeLessThan(BOUND_MS);

    // The numbers for the pull request.
    console.log(
      ["Timings for 10,000 logs:", ...Object.entries(timings).map(([step, took]) => `  ${step}: ${took.toFixed(1)} ms`)].join("\n"),
    );
  });
});

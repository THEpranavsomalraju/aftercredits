import { describe, expect, it, vi } from "vitest";
import { DOUBLE_BILL_DIRECTOR_MAX_CHARS, FILM_DETAILS_BATCH_MAX } from "@/lib/config";
import { fillDetails, filmDetailsAskedSchema, filmsToAsk, inRequests, runtimePending, type FilmDetailsAnswer } from "./details";
import { parseBills, type DoubleBill, type PairedFilm } from "./model";
import { askForMissing } from "./use-bill-details";

const NOW = "2026-12-22T10:00:00.000Z";
// Real ids, as a search gives them. The details here are made up by the tests' own film source.
const SUNSET = 599;
const MULHOLLAND = 1018;
const PERSONA = 797;
const STALKER = 1398;

/** A film as the search gives it: no director and no running time. */
function film(tmdbId: number, parts: Partial<PairedFilm> = {}): PairedFilm {
  return { filmId: `tmdb-${tmdbId}`, tmdbId, title: `Film ${tmdbId}`, inCatalogue: true, year: 1950, ...parts };
}

function bill(id: string, first: PairedFilm, second: PairedFilm): DoubleBill {
  return { id, first, second, line: `Why ${id}`, createdAt: NOW };
}

const known = (tmdbId: number) => film(tmdbId, { director: "Ana Reyes", runtime: 100 });
const answer = (films: FilmDetailsAnswer["films"], unavailable: number[] = []): FilmDetailsAnswer => ({ films, unavailable });

/** A made-up film source that has every film, and remembers each request. */
function source(detailOf: (tmdbId: number) => { director: string; runtime: number } | "unavailable" | "not a film") {
  const requests: number[][] = [];
  const ask = vi.fn(async (tmdbIds: number[]): Promise<FilmDetailsAnswer | null> => {
    requests.push(tmdbIds);
    const films = tmdbIds.flatMap((tmdbId) => {
      const detail = detailOf(tmdbId);
      return typeof detail === "string" ? [] : [{ tmdbId, ...detail }];
    });
    return { films, unavailable: tmdbIds.filter((tmdbId) => detailOf(tmdbId) === "unavailable") };
  });
  return { ask, requests };
}

/** Asks for what the bills lack and keeps every answer, as the profile does. Gives the bills afterwards. */
async function filled(bills: DoubleBill[], ask: Parameters<typeof askForMissing>[2], asked = new Set<number>()): Promise<DoubleBill[]> {
  let now = bills;
  await askForMissing(bills, asked, ask, (tmdbIds, found) => (now = fillDetails(now, tmdbIds, found)));
  return now;
}

describe("filmsToAsk", () => {
  it("asks for nothing when both films have a director and a running time", () => {
    expect(filmsToAsk([bill("a", known(SUNSET), known(MULHOLLAND))])).toEqual([]);
  });

  it("asks for the one film that lacks a director or a running time", () => {
    expect(filmsToAsk([bill("a", known(SUNSET), film(MULHOLLAND))])).toEqual([MULHOLLAND]);
    expect(filmsToAsk([bill("a", film(SUNSET, { director: "Ana Reyes" }), known(MULHOLLAND))])).toEqual([SUNSET]);
    expect(filmsToAsk([bill("a", known(SUNSET), film(MULHOLLAND, { runtime: 147 }))])).toEqual([MULHOLLAND]);
  });

  it("asks once for a film on two bills", () => {
    const bills = [bill("a", film(SUNSET), film(MULHOLLAND)), bill("b", film(PERSONA), film(SUNSET))];
    expect(filmsToAsk(bills)).toEqual([SUNSET, MULHOLLAND, PERSONA]);
  });

  it("never asks for a made-up film, which has no TMDB id, or a film already asked for", () => {
    const madeUp: PairedFilm = { filmId: "the-long-quiet", title: "The Long Quiet", inCatalogue: true };
    expect(filmsToAsk([bill("a", madeUp, film(SUNSET, { detailsChecked: true }))])).toEqual([]);
  });
});

describe("inRequests", () => {
  it("splits the films so no request names more than it may", () => {
    const ids = Array.from({ length: FILM_DETAILS_BATCH_MAX + 3 }, (_, at) => at + 1);
    expect(inRequests(ids).map((request) => request.length)).toEqual([FILM_DETAILS_BATCH_MAX, 3]);
    expect(inRequests([])).toEqual([]);
  });
});

describe("fillDetails", () => {
  it("fills the director and running time of a film that was asked for, and marks it", () => {
    const bills = [bill("a", known(SUNSET), film(MULHOLLAND))];
    const after = fillDetails(bills, [MULHOLLAND], answer([{ tmdbId: MULHOLLAND, director: "David Lynch", runtime: 147 }]));
    expect(after[0].second).toEqual({ ...film(MULHOLLAND), director: "David Lynch", runtime: 147, detailsChecked: true });
    expect(after[0].first).toBe(bills[0].first);
    expect(filmsToAsk(after)).toEqual([]);
  });

  it("fills every bill that shows the film", () => {
    const bills = [bill("a", film(SUNSET), known(MULHOLLAND)), bill("b", known(PERSONA), film(SUNSET))];
    const after = fillDetails(bills, [SUNSET], answer([{ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 }]));
    expect([after[0].first.director, after[1].second.director]).toEqual(["Billy Wilder", "Billy Wilder"]);
    expect([after[0].first.runtime, after[1].second.runtime]).toEqual([110, 110]);
  });

  it("keeps what the film already says, and fills only what is missing", () => {
    const bills = [bill("a", film(SUNSET, { runtime: 111 }), known(MULHOLLAND))];
    const after = fillDetails(bills, [SUNSET], answer([{ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 }]));
    expect(after[0].first).toMatchObject({ director: "Billy Wilder", runtime: 111 });
  });

  it("keeps a film with no director as it is, marked, so it is not asked for again", () => {
    const bills = [bill("a", film(SUNSET), known(MULHOLLAND))];
    const after = fillDetails(bills, [SUNSET], answer([{ tmdbId: SUNSET, director: "", runtime: 0 }]));
    expect(after[0].first).toEqual({ ...film(SUNSET), detailsChecked: true });
    expect(filmsToAsk(after)).toEqual([]);
    // What is kept can be read back: a director of "" or a running time of 0 would not be a film.
    expect(parseBills(JSON.stringify(after))).toEqual(after);
  });

  it("marks a film that is not a film, and leaves alone one that could not be looked up", () => {
    const bills = [bill("a", film(SUNSET), film(MULHOLLAND))];
    const after = fillDetails(bills, [SUNSET, MULHOLLAND], answer([], [MULHOLLAND]));
    expect(after[0].first.detailsChecked).toBe(true);
    expect(after[0].second).toBe(bills[0].second);
    expect(filmsToAsk(after)).toEqual([MULHOLLAND]);
  });

  it("changes nothing for a film that was not asked for, and hands back the very same bills", () => {
    const bills = [bill("a", film(SUNSET), film(MULHOLLAND))];
    expect(fillDetails(bills, [PERSONA], answer([{ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 }]))).toBe(bills);
    expect(fillDetails(bills, [SUNSET], answer([], [SUNSET]))).toBe(bills);
  });

  it("cuts a director's line that is too long to keep", () => {
    const bills = [bill("a", film(SUNSET), known(MULHOLLAND))];
    const after = fillDetails(bills, [SUNSET], answer([{ tmdbId: SUNSET, director: "A".repeat(DOUBLE_BILL_DIRECTOR_MAX_CHARS + 50), runtime: 110 }]));
    expect(after[0].first.director).toHaveLength(DOUBLE_BILL_DIRECTOR_MAX_CHARS);
    expect(parseBills(JSON.stringify(after))).toEqual(after);
  });
});

describe("runtimePending", () => {
  it("is true only while a running time may still arrive", () => {
    expect(runtimePending(bill("a", known(SUNSET), film(MULHOLLAND)))).toBe(true);
    expect(runtimePending(bill("a", known(SUNSET), known(MULHOLLAND)))).toBe(false);
    expect(runtimePending(bill("a", known(SUNSET), film(MULHOLLAND, { detailsChecked: true })))).toBe(false);
    // A director alone is still to come, and the running time is known.
    expect(runtimePending(bill("a", known(SUNSET), film(MULHOLLAND, { runtime: 147 })))).toBe(false);
  });
});

describe("askForMissing", () => {
  it("asks nothing when both films are known", async () => {
    const { ask } = source(() => ({ director: "Ana Reyes", runtime: 100 }));
    const bills = [bill("a", known(SUNSET), known(MULHOLLAND))];
    expect(await filled(bills, ask)).toBe(bills);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks for the one film that is missing, and keeps what comes", async () => {
    const { ask, requests } = source(() => ({ director: "David Lynch", runtime: 147 }));
    const after = await filled([bill("a", known(SUNSET), film(MULHOLLAND))], ask);
    expect(requests).toEqual([[MULHOLLAND]]);
    expect(after[0].second).toMatchObject({ director: "David Lynch", runtime: 147 });
  });

  it("keeps what is known when the request fails, and asks again on a later visit but not on this one", async () => {
    const bills = [bill("a", known(SUNSET), film(MULHOLLAND))];
    const asked = new Set<number>();
    for (const failing of [async () => null, async () => Promise.reject(new Error("offline"))]) {
      const ask = vi.fn(failing);
      asked.clear();
      expect(await filled(bills, ask, asked)).toBe(bills);
      expect(ask).toHaveBeenCalledTimes(1);
      // The same visit: the film was asked for, so it is left alone.
      expect(await filled(bills, ask, asked)).toBe(bills);
      expect(ask).toHaveBeenCalledTimes(1);
    }
    // A later visit starts with nothing asked.
    const { ask, requests } = source(() => ({ director: "David Lynch", runtime: 147 }));
    expect((await filled(bills, ask))[0].second.director).toBe("David Lynch");
    expect(requests).toEqual([[MULHOLLAND]]);
  });

  it("asks once for the same film on two bills, in one request with the others", async () => {
    const { ask, requests } = source((tmdbId) => ({ director: `Director of ${tmdbId}`, runtime: 90 }));
    const after = await filled([bill("a", film(SUNSET), film(MULHOLLAND)), bill("b", film(PERSONA), film(SUNSET))], ask);
    expect(requests).toEqual([[SUNSET, MULHOLLAND, PERSONA]]);
    expect(after.flatMap((one) => [one.first.director, one.second.director])).toEqual([
      `Director of ${SUNSET}`,
      `Director of ${MULHOLLAND}`,
      `Director of ${PERSONA}`,
      `Director of ${SUNSET}`,
    ]);
    // Everything is kept, so the next visit asks for nothing.
    expect(await filled(after, ask)).toBe(after);
    expect(requests).toHaveLength(1);
  });

  it("keeps a film with no director once, with its running time, and does not ask for it again", async () => {
    const { ask, requests } = source((tmdbId) => (tmdbId === STALKER ? { director: "", runtime: 162 } : { director: "Ana Reyes", runtime: 100 }));
    const after = await filled([bill("a", film(STALKER), film(SUNSET))], ask);
    expect(after[0].first).toEqual({ ...film(STALKER), runtime: 162, detailsChecked: true });
    expect(after[0].second.director).toBe("Ana Reyes");
    await filled(after, ask);
    expect(requests).toHaveLength(1);
  });

  it("asks again later for a film the source could not look up, and never again for one that is not a film", async () => {
    const { ask, requests } = source((tmdbId) => (tmdbId === SUNSET ? "unavailable" : "not a film"));
    const after = await filled([bill("a", film(SUNSET), film(MULHOLLAND))], ask);
    expect(filmsToAsk(after)).toEqual([SUNSET]);
    await filled(after, ask);
    expect(requests).toEqual([[SUNSET, MULHOLLAND], [SUNSET]]);
  });
});

describe("filmDetailsAskedSchema", () => {
  it("reads TMDB ids with commas between, and refuses anything else", () => {
    expect(filmDetailsAskedSchema.parse({ ids: "599,1018" })).toEqual({ ids: [599, 1018] });
    for (const ids of ["", "599,", "tmdb-599", "0", "-4", "1.5", "599;1018", Array.from({ length: FILM_DETAILS_BATCH_MAX + 1 }, (_, at) => at + 1).join(",")]) {
      expect(filmDetailsAskedSchema.safeParse({ ids }).success, ids).toBe(false);
    }
    expect(filmDetailsAskedSchema.safeParse({}).success).toBe(false);
  });
});

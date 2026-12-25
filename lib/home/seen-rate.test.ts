import { describe, expect, it } from "vitest";
import { LOGS_MAX } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { toAdd } from "@/lib/logs/account";
import { myLogSchema, type MyLog } from "@/lib/logs/mine";
import { batchAddSchema } from "@/lib/logs/wire";
import { logFilmOf, withRating } from "./seen-rate";

// Every film and log here is made up.
const orbit: ListedFilm = { id: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019, director: "", accent: "#7fb6c9", poster: "https://image.tmdb.org/t/p/w500/orbit.jpg" };
const made = { id: "00000000-0000-4000-8000-000000000001", at: "2026-12-24T10:00:00.000Z" };
const log = (more: Partial<MyLog> = {}): MyLog => ({ id: "00000000-0000-4000-8000-000000000009", film: logFilmOf(orbit), rating: 3, text: "", loggedAt: "2026-12-01T10:00:00.000Z", ...more });

describe("withRating", () => {
  it("logs a film they have no log of: the rating, no words and no watch date", () => {
    const rated = withRating([], orbit, 4.5, made);
    expect(rated.added).toBe(true);
    expect(rated.logs).toEqual([rated.log]);
    expect(rated.log).toEqual({ id: made.id, film: { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019, accent: "#7fb6c9", poster: orbit.poster }, rating: 4.5, text: "", loggedAt: made.at });
    expect(rated.log).not.toHaveProperty("watchedOn");
  });

  it("makes a log the browser keeps as it is and the batch route takes", () => {
    const { log: rated } = withRating([], orbit, 4.5, made);
    expect(myLogSchema.safeParse(rated).success).toBe(true);
    const sent = batchAddSchema.safeParse(toAdd(rated!, 27205));
    expect(sent.success).toBe(true);
    expect(sent.data).toMatchObject({ tmdbId: 27205, rating: 4.5, text: "", onlyMe: false, unpublished: false });
    expect(sent.data?.watchedOn).toBeUndefined();
    expect(sent.data?.importId).toBeUndefined();
  });

  it("changes the rating of the log they have, and never logs the film twice", () => {
    const before = [log({ text: "Slow, and right to be.", watchedOn: "2026-03-01" })];
    const rated = withRating(before, orbit, 5, made);
    expect(rated.added).toBe(false);
    expect(rated.logs).toEqual([{ ...before[0], rating: 5 }]);
    expect(rated.log).toBe(rated.logs[0]);
  });

  it("changes the newest log of a film logged more than once", () => {
    const old = log({ id: "00000000-0000-4000-8000-000000000002", watchedOn: "2020-01-01" });
    const late = log({ id: "00000000-0000-4000-8000-000000000003", watchedOn: "2026-01-01" });
    const rated = withRating([old, late], orbit, 1, made);
    expect(rated.logs).toEqual([old, { ...late, rating: 1 }]);
  });

  it("knows the film by its TMDB id, however the log names it", () => {
    const imported = log({ film: { filmId: "a-quiet-orbit", tmdbId: 27205, title: "A Quiet Orbit" } });
    expect(withRating([imported], orbit, 2, made).logs).toEqual([{ ...imported, rating: 2 }]);
  });

  it("hands back the very same logs when the rating is the one they gave", () => {
    const before = [log()];
    const rated = withRating(before, orbit, 3, made);
    expect(rated.logs).toBe(before);
    expect(rated.log).toBe(before[0]);
  });

  it("adds nothing to a log that is full", () => {
    const other = { ...logFilmOf(orbit), filmId: "tmdb-1", tmdbId: 1 };
    const full = Array.from({ length: LOGS_MAX }, (_, index) => log({ id: `full-${index}`, film: other }));
    expect(withRating(full, orbit, 4, made)).toEqual({ logs: full, log: null, added: false });
  });
});

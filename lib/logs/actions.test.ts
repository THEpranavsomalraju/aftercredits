import { afterEach, describe, expect, it, vi } from "vitest";
import { EVERYONE_MIN_RATINGS } from "@/lib/config";
import type { Film } from "@/lib/films/types";
import { checkLog, everyoneAfterSaving } from "./actions";

const getFilm = vi.hoisted(() => vi.fn<(id: string) => Promise<Film | null>>());
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/films/source", () => ({ getFilm }));
vi.mock("@/lib/auth/session", () => ({ whoIsAsking: async () => ({ signedIn: session.signedIn, id: null }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

afterEach(() => {
  vi.clearAllMocks();
  session.signedIn = true;
});

const log = { filmId: "tmdb-101", rating: 4, text: "" };

describe("checkLog", () => {
  it("answers, and does not throw, when the film could not be looked up", async () => {
    getFilm.mockRejectedValue(new Error("TMDB answered 503 for film 101"));
    expect(await checkLog(log)).toEqual({ ok: false, message: expect.stringContaining("Try again") });
  });

  it("says so when there is no such film", async () => {
    getFilm.mockResolvedValue(null);
    expect(await checkLog(log)).toEqual({ ok: false, message: expect.stringContaining("wasn’t found") });
  });

  it("says who directed the film, for a log of a film picked from a search", async () => {
    getFilm.mockResolvedValue({ id: "tmdb-101", title: "Halogen", director: "Ines Varga", ratingCount: 0, everyoneScore: 0 } as Film);
    expect(await checkLog(log)).toMatchObject({ ok: true, director: "Ines Varga" });
  });

  it("answers with the number the film's page shows under Everyone, and says when it is TMDB's", async () => {
    const film = { id: "tmdb-101", title: "Halogen", director: "", ratingCount: 0, everyoneScore: 0 } as Film;

    getFilm.mockResolvedValue({ ...film, tmdbRating: { average: 8.69, votes: 900 } });
    expect(await checkLog(log)).toMatchObject({ everyoneScore: 4.3, everyoneFromTmdb: true, ratingCount: 0 });

    getFilm.mockResolvedValue(film);
    expect(await checkLog(log)).toMatchObject({ everyoneScore: null, everyoneFromTmdb: false });

    getFilm.mockResolvedValue({ ...film, ratingCount: EVERYONE_MIN_RATINGS, everyoneScore: 3.8, tmdbRating: { average: 8.69, votes: 900 } });
    expect(await checkLog(log)).toMatchObject({ everyoneScore: 3.8, everyoneFromTmdb: false });
  });
});

describe("everyoneAfterSaving", () => {
  const film = { id: "tmdb-101", title: "Halogen", director: "", ratingCount: 0, everyoneScore: 0 } as Film;
  const none = { everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0 };

  it("answers with the number the film's page shows, to one decimal, and says when it is TMDB's", async () => {
    getFilm.mockResolvedValue({ ...film, tmdbRating: { average: 8.69, votes: 900 } });
    expect(await everyoneAfterSaving(101)).toEqual({ everyoneScore: 4.3, everyoneFromTmdb: true, ratingCount: 0 });
    expect(getFilm).toHaveBeenCalledWith("tmdb-101");

    getFilm.mockResolvedValue({ ...film, ratingCount: EVERYONE_MIN_RATINGS, everyoneScore: 3.9375 });
    expect(await everyoneAfterSaving(101)).toEqual({ everyoneScore: 3.9, everyoneFromTmdb: false, ratingCount: EVERYONE_MIN_RATINGS });
  });

  it("gives no number for a film with none, a film that is not there, and a film that could not be looked up", async () => {
    getFilm.mockResolvedValue(film);
    expect(await everyoneAfterSaving(101)).toEqual(none);
    getFilm.mockResolvedValue(null);
    expect(await everyoneAfterSaving(101)).toEqual(none);
    getFilm.mockRejectedValue(new Error("The database is down."));
    expect(await everyoneAfterSaving(101)).toEqual(none);
  });

  it("looks nothing up for a person who is not signed in, or for anything that is not a TMDB id", async () => {
    for (const id of ["101", 0, -4, 1.5, null, { id: 101 }]) expect(await everyoneAfterSaving(id)).toEqual(none);
    session.signedIn = false;
    expect(await everyoneAfterSaving(101)).toEqual(none);
    expect(getFilm).not.toHaveBeenCalled();
  });
});

describe("the rate limit on checkLog", () => {
  it("is the one for writing a log, and says when to try again without looking the film up", async () => {
    overLimit.mockResolvedValueOnce(45);
    expect(await checkLog(log)).toEqual({ ok: false, message: "That’s too many in a short time. Try again in 45 seconds." });
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("logs-write", null);
    expect(getFilm).not.toHaveBeenCalled();
  });
});

describe("the rate limit on everyoneAfterSaving", () => {
  it("has a count of its own, and over the limit gives no number without looking the film up", async () => {
    getFilm.mockResolvedValue({ id: "tmdb-101", title: "Halogen", director: "", ratingCount: 0, everyoneScore: 0 } as Film);
    await everyoneAfterSaving(101);
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("score-after-save", null);

    getFilm.mockClear();
    overLimit.mockResolvedValueOnce(30);
    expect(await everyoneAfterSaving(101)).toEqual({ everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0 });
    expect(getFilm).not.toHaveBeenCalled();
  });
});

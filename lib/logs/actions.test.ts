import { afterEach, describe, expect, it, vi } from "vitest";
import { EVERYONE_MIN_RATINGS } from "@/lib/config";
import type { Film } from "@/lib/films/types";
import { checkLog } from "./actions";

const getFilm = vi.hoisted(() => vi.fn<() => Promise<Film | null>>());
vi.mock("@/lib/films/source", () => ({ getFilm }));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));

afterEach(() => vi.clearAllMocks());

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

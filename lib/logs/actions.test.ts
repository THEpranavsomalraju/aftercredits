import { afterEach, describe, expect, it, vi } from "vitest";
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
});

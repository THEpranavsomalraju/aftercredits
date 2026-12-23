import { afterEach, describe, expect, it, vi } from "vitest";
import type { Film } from "@/lib/films/types";
import { saveLog } from "./actions";

const getFilm = vi.hoisted(() => vi.fn<() => Promise<Film | null>>());
vi.mock("@/lib/films/source", () => ({ getFilm, listFilms: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));

afterEach(() => vi.clearAllMocks());

const log = { filmId: "tmdb-101", rating: 4, text: "" };

describe("saveLog", () => {
  it("answers, and does not throw, when the film could not be looked up", async () => {
    getFilm.mockRejectedValue(new Error("TMDB answered 503 for film 101"));
    expect(await saveLog(log)).toEqual({ ok: false, message: expect.stringContaining("Try again") });
  });

  it("says so when there is no such film", async () => {
    getFilm.mockResolvedValue(null);
    expect(await saveLog(log)).toEqual({ ok: false, message: expect.stringContaining("could not find") });
  });
});

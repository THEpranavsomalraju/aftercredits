import { describe, expect, it, vi } from "vitest";
import { IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import type { MatchChunkResult } from "@/lib/import/actions";
import { matchSourceChunk, type Askers } from "./match";
import type { SourceFilm } from "./types";

// The real questions go to the server. Here they are stand-ins, so nothing is imported from it.
vi.mock("@/lib/import/actions", () => ({ matchImportedFilms: vi.fn() }));
vi.mock("./imdb-actions", () => ({ matchImdbFilms: vi.fn() }));

// Made-up films.
const film = (title: string, more: Partial<SourceFilm> = {}): SourceFilm => ({ title, year: 2019, rating: null, review: null, ...more });

/** Answers every film with a match named after how it was asked about. */
function askers(): Askers & { byTitle: ReturnType<typeof vi.fn>; byImdbId: ReturnType<typeof vi.fn> } {
  const answer = (offset: number) =>
    vi.fn(async (films: unknown): Promise<MatchChunkResult> => ({
      ok: true,
      matches: (films as { title: string }[]).map((one, index) => ({ tmdbId: offset + index, title: one.title })),
    }));
  return { byTitle: answer(100), byImdbId: answer(200) };
}

describe("matchSourceChunk", () => {
  it("does not ask about a film that already has its TMDB id", async () => {
    const ask = askers();
    const known = { tmdbId: 7, title: "Orbit", year: 2019 };
    const result = await matchSourceChunk([film("Orbit", { known })], "stop", ask);
    expect(result).toEqual({ ok: true, matches: [known] });
    expect(ask.byTitle).not.toHaveBeenCalled();
    expect(ask.byImdbId).not.toHaveBeenCalled();
  });

  it("asks by IMDb id where there is one and by title otherwise, and keeps the order", async () => {
    const ask = askers();
    const result = await matchSourceChunk(
      [film("By Title"), film("By Id", { imdbId: "tt9000001" }), film("Known", { known: { tmdbId: 7, title: "Known" } }), film("Also Title", { year: null })],
      "stop",
      ask,
    );
    expect(result).toEqual({
      ok: true,
      matches: [
        { tmdbId: 100, title: "By Title" },
        { tmdbId: 200, title: "By Id" },
        { tmdbId: 7, title: "Known" },
        { tmdbId: 101, title: "Also Title" },
      ],
    });
    expect(ask.byImdbId).toHaveBeenCalledWith([{ imdbId: "tt9000001", title: "By Id", year: 2019 }]);
    expect(ask.byTitle).toHaveBeenCalledWith([
      { title: "By Title", year: 2019 },
      { title: "Also Title", year: null },
    ]);
  });

  it("cuts a title to the longest the server takes", async () => {
    const ask = askers();
    await matchSourceChunk([film("x".repeat(IMPORT_TITLE_MAX_CHARS + 50))], "stop", ask);
    expect(ask.byTitle.mock.calls[0][0][0].title).toHaveLength(IMPORT_TITLE_MAX_CHARS);
  });

  it("passes a refusal on", async () => {
    const ask = askers();
    const refusal: MatchChunkResult = { ok: false, reason: "failed", message: "Try again." };
    ask.byTitle.mockResolvedValue(refusal);
    expect(await matchSourceChunk([film("Orbit")], "leave-out", ask)).toBe(refusal);
  });

  it("can leave out what needed matching when matching is not available, and still answer for the rest", async () => {
    const ask = askers();
    const unavailable: MatchChunkResult = { ok: false, reason: "unavailable", message: "Not now." };
    ask.byTitle.mockResolvedValue(unavailable);
    const known = { tmdbId: 7, title: "Known" };
    const films = [film("Orbit"), film("Known", { known })];

    expect(await matchSourceChunk(films, "leave-out", ask)).toEqual({ ok: true, matches: [null, known] });
    expect(await matchSourceChunk(films, "stop", ask)).toBe(unavailable);
  });
});

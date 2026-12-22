import { describe, expect, it } from "vitest";
import { IMPORT_ASIDE_MAX, IMPORT_UNDO_MAX } from "@/lib/config";
import { parseTrail, type AsideFilm, type ImportRecord } from "./trail";

// Every film here is made up.
const NOW = "2026-12-22T10:00:00.000Z";
const film = (n: number): AsideFilm => ({ id: `film ${n}|2001`, importId: "first", title: `Film ${n}`, year: 2001, logged: true, rating: 4, wanted: false, lists: [] });
const record = (n: number): ImportRecord => ({ importId: `import-${n}`, at: NOW, savedFilmIds: ["tmdb-3"], lists: [{ listId: "list-1", source: "https://boxd.it/list1", filmIds: ["tmdb-4"] }], before: [] });

describe("parseTrail", () => {
  it("reads back what was kept", () => {
    const trail = { aside: [film(1), film(2)], imports: [record(1)] };
    expect(parseTrail(JSON.stringify(trail))).toEqual(trail);
  });

  it("gives an empty trail for nothing, for damaged text, and for text that is not a trail", () => {
    const empty = { aside: [], imports: [] };
    expect(parseTrail(null)).toEqual(empty);
    expect(parseTrail("{not json")).toEqual(empty);
    expect(parseTrail("[1, 2]")).toEqual(empty);
    expect(parseTrail('{"aside": "no"}')).toEqual(empty);
  });

  it("drops an entry that is not what it should be, and keeps the rest", () => {
    const text = JSON.stringify({
      aside: [film(1), { ...film(2), rating: 9 }, { title: "No id" }, film(1), "x"],
      imports: [record(1), { importId: "bad", at: "yesterday" }, record(1)],
    });
    expect(parseTrail(text)).toEqual({ aside: [film(1)], imports: [record(1)] });
  });

  it("keeps no more than the limits: the first films set aside, and the newest imports", () => {
    const trail = {
      aside: Array.from({ length: IMPORT_ASIDE_MAX + 2 }, (_, n) => film(n)),
      imports: Array.from({ length: IMPORT_UNDO_MAX + 2 }, (_, n) => record(n)),
    };
    const read = parseTrail(JSON.stringify(trail));
    expect(read.aside).toHaveLength(IMPORT_ASIDE_MAX);
    expect(read.imports).toHaveLength(IMPORT_UNDO_MAX);
    expect(read.imports[0].importId).toBe("import-2");
  });
});

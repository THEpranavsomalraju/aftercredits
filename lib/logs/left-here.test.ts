import { afterEach, describe, expect, it, vi } from "vitest";
import { answerKey, browserAnswers, keptWithout, listWithout, removeFromBoth } from "./left-here";

// Every film and log here is made up.

const log = (id: string, tmdbId = 27205) => ({ id, film: { filmId: `tmdb-${tmdbId}`, tmdbId, title: "A Quiet Orbit" }, text: "", loggedAt: "2025-06-01T10:00:00.000Z" });
const kept = (tmdbId: number) => ({ tmdbId, title: "An Older Import", importId: "old", importedAt: "2024-01-01T10:00:00.000Z" });

describe("deleting from the list a browser kept", () => {
  it("takes out exactly the logs named", () => {
    expect(listWithout([log("a"), log("b"), log("c")], new Set(["a", "c"]))).toEqual([log("b")]);
  });

  it("leaves what is not a log where it is: it was never read, so it was never moved", () => {
    const stored = [log("a"), { id: "a-note", not: "a log" }, "text", null];
    expect(listWithout(stored, new Set(["a", "a-note"]))).toEqual([{ id: "a-note", not: "a log" }, "text", null]);
  });

  it("leaves a second entry with an id that was read once", () => {
    const twice = { ...log("a"), text: "A second entry under the same id." };
    expect(listWithout([log("a"), twice], new Set(["a"]))).toEqual([twice]);
  });

  it("gives nothing to write when what is stored is not a list", () => {
    expect(listWithout({ logs: [] }, new Set(["a"]))).toBeNull();
    expect(listWithout(undefined, new Set(["a"]))).toBeNull();
  });
});

describe("deleting from the films an old import kept", () => {
  it("takes out exactly the films named, by the ids they are read under", () => {
    const text = JSON.stringify([kept(1), kept(2), kept(3)]);
    expect(keptWithout(text, new Set(["kept-1", "kept-3"]))).toEqual([kept(2)]);
  });

  it("leaves an entry that could not be read, and a film that is there a second time", () => {
    const text = JSON.stringify([kept(1), { tmdbId: 1, title: "" }, kept(1)]);
    expect(keptWithout(text, new Set(["kept-1"]))).toEqual([{ tmdbId: 1, title: "" }, kept(1)]);
  });

  it("gives nothing to write when the text is not a list", () => {
    expect(keptWithout(null, new Set(["kept-1"]))).toBeNull();
    expect(keptWithout("{", new Set(["kept-1"]))).toBeNull();
  });
});

describe("deleting from both places", () => {
  const ids = new Set(["a", "kept-1"]);
  const refuse = () => {
    throw new Error("refused");
  };

  it("says how many are gone from the two together", async () => {
    expect(await removeFromBoth(ids, async () => 1, () => 1)).toEqual({ deleted: 2, refused: false });
  });

  it("does not call it a failure of the whole when the list gave its logs up and the old import's key refused", async () => {
    expect(await removeFromBoth(ids, async () => 1, refuse)).toEqual({ deleted: 1, refused: true });
  });

  it("still deletes the old import's films when the list refused, and says a place refused", async () => {
    expect(await removeFromBoth(ids, async () => refuse(), () => 1)).toEqual({ deleted: 1, refused: true });
    expect(await removeFromBoth(ids, async () => refuse(), refuse)).toEqual({ deleted: 0, refused: true });
  });

  it("touches neither place when no log is named", async () => {
    expect(await removeFromBoth(new Set(), async () => refuse(), refuse)).toEqual({ deleted: 0, refused: false });
  });
});

describe("a person's answer", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage() {
    const held = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) });
    return held;
  }

  it("is remembered for that person only", () => {
    const held = stubStorage();
    const answers = browserAnswers();
    answers.remember("tess", "not-mine");
    expect(held.get(answerKey("tess"))).toBe("not-mine");
    expect(browserAnswers().of("tess")).toBe("not-mine");
    expect(browserAnswers().of("mara")).toBeNull();
  });

  it("is not read from anything else stored under the key", () => {
    stubStorage().set(answerKey("tess"), "yes");
    expect(browserAnswers().of("tess")).toBeNull();
  });

  it("lasts while the page is open in a browser that refuses storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("refused");
      },
      setItem: () => {
        throw new Error("refused");
      },
    });
    const answers = browserAnswers();
    answers.remember("tess", "moved");
    expect(answers.of("tess")).toBe("moved");
    expect(answers.of("mara")).toBeNull();
  });
});

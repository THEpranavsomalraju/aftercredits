import { describe, expect, it } from "vitest";
import { NO_LOGS, type LogFilm, type MyLog } from "./mine";
import { createLogStore, type LogKeeper } from "./store";

// Every film and log here is made up. The keeper is a fake, so no browser is needed.
const NOW = "2026-12-22T10:00:00.000Z";
const orbit: LogFilm = { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019 };
const halogen: LogFilm = { filmId: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022 };

const log = (id: string, film: LogFilm = orbit, more: Partial<MyLog> = {}): MyLog => ({ id, film, watchedOn: "2026-03-01", text: "", loggedAt: NOW, ...more });

type Fake = LogKeeper & {
  /** What is on the "device". Another tab can change it. */
  stored: unknown;
  loads: number;
  saves: MyLog[][];
  announced: number;
  watchers: Set<() => void>;
  failLoad: boolean;
  failSave: boolean;
  /** Another tab saved these and said so. */
  otherTabSaves: (logs: unknown) => void;
};

function fakeKeeper(stored: unknown = undefined): Fake {
  const keeper: Fake = {
    stored,
    loads: 0,
    saves: [],
    announced: 0,
    watchers: new Set(),
    failLoad: false,
    failSave: false,
    async load() {
      keeper.loads++;
      if (keeper.failLoad) throw new Error("storage is off");
      return keeper.stored;
    },
    async save(logs) {
      if (keeper.failSave) throw new Error("storage is full");
      keeper.saves.push(logs);
      keeper.stored = logs;
    },
    watch(onChange) {
      keeper.watchers.add(onChange);
      return () => keeper.watchers.delete(onChange);
    },
    announce() {
      keeper.announced++;
    },
    otherTabSaves(logs) {
      keeper.stored = logs;
      for (const watcher of keeper.watchers) watcher();
    },
  };
  return keeper;
}

/** Lets every promise that is already on its way finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createLogStore", () => {
  it("is empty and not ready until the logs have been read", async () => {
    const keeper = fakeKeeper([log("a")]);
    const store = createLogStore(keeper);

    expect(store.read()).toBe(NO_LOGS);
    expect(store.isReady()).toBe(false);
    // Nothing is read until someone asks.
    expect(keeper.loads).toBe(0);

    await store.ready();
    expect(store.isReady()).toBe(true);
    expect(store.read()).toEqual([log("a")]);
  });

  it("reads the device once, however often it is asked", async () => {
    const keeper = fakeKeeper([log("a")]);
    const store = createLogStore(keeper);
    await Promise.all([store.ready(), store.ready()]);
    await store.ready();
    expect(keeper.loads).toBe(1);
  });

  it("hands back the very same list until something is written", async () => {
    const store = createLogStore(fakeKeeper([log("a")]));
    await store.ready();
    const first = store.read();
    expect(store.read()).toBe(first);

    const next = [...first, log("b", halogen)];
    store.write(next);
    expect(store.read()).toBe(next);
    expect(store.read()).toBe(next);
  });

  it("tells everyone who subscribed once the logs are read, and after every write", async () => {
    const store = createLogStore(fakeKeeper([log("a")]));
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    // Subscribing starts the reading.
    await store.ready();
    expect(calls).toBe(1);

    store.write([log("a"), log("b", halogen)]);
    expect(calls).toBe(2);

    stop();
    store.write([log("a")]);
    expect(calls).toBe(2);
  });

  it("saves what is written, tells the other tabs, and says it was kept", async () => {
    const keeper = fakeKeeper();
    const store = createLogStore(keeper);
    await store.ready();

    const logs = [log("a")];
    store.write(logs);
    expect(await store.kept()).toBe(true);
    expect(keeper.saves).toEqual([logs]);
    expect(keeper.stored).toBe(logs);
    expect(keeper.announced).toBe(1);
  });

  it("saves one write after another, so the newest is what stays on the device", async () => {
    const keeper = fakeKeeper();
    const store = createLogStore(keeper);
    await store.ready();

    store.write([log("a")]);
    store.write([log("a"), log("b", halogen)]);
    store.write([log("b", halogen)]);
    expect(await store.kept()).toBe(true);
    expect(keeper.saves.map((saved) => saved.map((one) => one.id))).toEqual([["a"], ["a", "b"], ["b"]]);
    expect(keeper.stored).toEqual([log("b", halogen)]);
  });

  it("keeps the one empty list when everything is removed", async () => {
    const store = createLogStore(fakeKeeper([log("a")]));
    await store.ready();
    store.write([]);
    expect(store.read()).toBe(NO_LOGS);
  });

  it("says the write was not kept when the device refuses it, and still has the logs while the page is open", async () => {
    const keeper = fakeKeeper();
    const store = createLogStore(keeper);
    await store.ready();
    expect(await store.kept()).toBe(true);

    keeper.failSave = true;
    const logs = [log("a")];
    store.write(logs);
    expect(await store.kept()).toBe(false);
    expect(store.read()).toBe(logs);
    // Nothing was saved, so the other tabs are told nothing.
    expect(keeper.announced).toBe(0);

    // A later write that the device takes is kept again.
    keeper.failSave = false;
    store.write([log("a"), log("b", halogen)]);
    expect(await store.kept()).toBe(true);
    expect(keeper.saves).toHaveLength(1);
  });

  it("starts empty when the device cannot be read, and still works", async () => {
    const keeper = fakeKeeper([log("a")]);
    keeper.failLoad = true;
    const store = createLogStore(keeper);
    let calls = 0;
    store.subscribe(() => calls++);

    await store.ready();
    expect(store.isReady()).toBe(true);
    expect(store.read()).toBe(NO_LOGS);
    expect(calls).toBe(1);

    store.write([log("b", halogen)]);
    expect(store.read()).toEqual([log("b", halogen)]);
    expect(await store.kept()).toBe(true);
  });

  it("checks what it reads back: an entry that is not a log is dropped, and so is a second log with the same id", async () => {
    const stored = [log("a"), { ...log("b"), rating: 99 }, "nonsense", null, { id: "c" }, log("a", halogen), log("d", halogen)];
    const store = createLogStore(fakeKeeper(stored));
    await store.ready();
    expect(store.read()).toEqual([log("a"), log("d", halogen)]);
  });

  it("reads anything that is not a list as no logs", async () => {
    for (const stored of [undefined, null, "[]", { logs: [log("a")] }, 12]) {
      const store = createLogStore(fakeKeeper(stored));
      await store.ready();
      expect(store.read()).toBe(NO_LOGS);
    }
  });

  describe("logs kept some older way", () => {
    it("are merged in once, after the first read, and saved", async () => {
      const keeper = fakeKeeper([log("a")]);
      let asked = 0;
      let cleared = 0;
      const older = [log("kept-2", halogen, { importId: "old" }), log("a", halogen)];
      const store = createLogStore(keeper, {
        read: () => {
          asked++;
          return older;
        },
        clear: () => cleared++,
      });

      await store.ready();
      // A log whose id is here already is not added again.
      expect(store.read()).toEqual([log("a"), log("kept-2", halogen, { importId: "old" })]);
      expect(await store.kept()).toBe(true);
      expect(keeper.saves).toEqual([[log("a"), log("kept-2", halogen, { importId: "old" })]]);
      expect(keeper.announced).toBe(1);
      // Only now that they are safely saved is the older place cleared.
      await settle();
      expect(cleared).toBe(1);

      await store.ready();
      store.write(store.read().slice(0, 1));
      await store.kept();
      expect(asked).toBe(1);
    });

    it("stay where they were when the device refuses to save them", async () => {
      const keeper = fakeKeeper();
      keeper.failSave = true;
      let cleared = 0;
      const store = createLogStore(keeper, { read: () => [log("kept-2", halogen, { importId: "old" })], clear: () => cleared++ });
      await store.ready();
      expect(await store.kept()).toBe(false);
      await settle();
      expect(store.read().map((one) => one.id)).toEqual(["kept-2"]);
      expect(cleared).toBe(0);
    });

    it("are not asked for before the logs are read, and save nothing when there are none", async () => {
      const keeper = fakeKeeper([log("a")]);
      let asked = 0;
      const store = createLogStore(keeper, {
        read: () => {
          asked++;
          return [];
        },
        clear: () => {},
      });
      expect(asked).toBe(0);
      await store.ready();
      await store.kept();
      expect(asked).toBe(1);
      expect(keeper.saves).toEqual([]);
    });

    it("are still taken when the device could not be read", async () => {
      const keeper = fakeKeeper();
      keeper.failLoad = true;
      const store = createLogStore(keeper, { read: () => [log("kept-2", halogen, { importId: "old" })], clear: () => {} });
      await store.ready();
      expect(store.read().map((one) => one.id)).toEqual(["kept-2"]);
    });
  });

  describe("another tab", () => {
    it("is watched only while someone is subscribed", () => {
      const keeper = fakeKeeper();
      const store = createLogStore(keeper);
      expect(keeper.watchers.size).toBe(0);

      const stopOne = store.subscribe(() => {});
      const stopTwo = store.subscribe(() => {});
      expect(keeper.watchers.size).toBe(1);

      stopOne();
      expect(keeper.watchers.size).toBe(1);
      stopTwo();
      expect(keeper.watchers.size).toBe(0);
    });

    it("saving makes this one read the logs again and tell its subscribers", async () => {
      const keeper = fakeKeeper([log("a")]);
      const store = createLogStore(keeper);
      let calls = 0;
      store.subscribe(() => calls++);
      await store.ready();
      expect(calls).toBe(1);

      keeper.otherTabSaves([log("a"), log("b", halogen)]);
      await settle();
      expect(store.read()).toEqual([log("a"), log("b", halogen)]);
      expect(calls).toBe(2);
      expect(keeper.loads).toBe(2);
    });

    it("has what it saved checked like anything else read back", async () => {
      const keeper = fakeKeeper([log("a")]);
      const store = createLogStore(keeper);
      store.subscribe(() => {});
      await store.ready();

      keeper.otherTabSaves([log("a"), { id: "broken" }]);
      await settle();
      expect(store.read()).toEqual([log("a")]);
    });

    it("is not missed when it saves while this tab is still reading for the first time", async () => {
      const keeper = fakeKeeper([log("a")]);
      const store = createLogStore(keeper);
      store.subscribe(() => {});
      // The message arrives while the first read is still on its way, so this tab reads once more before it is ready.
      keeper.otherTabSaves([log("a"), log("b", halogen)]);
      await store.ready();
      await settle();
      expect(keeper.loads).toBe(2);
      expect(store.read()).toEqual([log("a"), log("b", halogen)]);
    });

    it("leaves this tab's logs as they are when the reading again fails", async () => {
      const keeper = fakeKeeper([log("a")]);
      const store = createLogStore(keeper);
      let calls = 0;
      store.subscribe(() => calls++);
      await store.ready();

      keeper.failLoad = true;
      keeper.otherTabSaves([log("b", halogen)]);
      await settle();
      expect(store.read()).toEqual([log("a")]);
      expect(calls).toBe(1);
    });

    it("does not undo a write this tab is still saving", async () => {
      const keeper = fakeKeeper([log("a")]);
      const store = createLogStore(keeper);
      store.subscribe(() => {});
      await store.ready();

      // This tab writes, and a message from another tab lands before the save is done.
      const mine = [log("a"), log("mine", halogen)];
      store.write(mine);
      for (const watcher of keeper.watchers) watcher();
      await settle();
      expect(store.read()).toEqual(mine);
    });
  });
});

describe("adding one log where the browser keeps it", () => {
  const typed = { id: "new", film: halogen, watchedOn: "2026-03-02", loggedAt: NOW, rating: 4, text: " Bright. ", versionNote: "", where: "", watchedWith: "", didNotFinish: false, onlyMe: false, spoilers: false };
  const checked = { ok: true as const, everyoneScore: 3.9, everyoneFromTmdb: false, ratingCount: 12, counted: true, scored: true, log: { rating: 4, text: "Bright." }, director: "Ines Varga" };

  it("keeps the log as the server checked it, with the director the server found, and hands back what the window shows", async () => {
    const keeper = fakeKeeper([log("a")]);
    const sent: unknown[] = [];
    const store = createLogStore(keeper, undefined, async (input) => (sent.push(input), checked));

    const outcome = await store.add(typed);
    const kept = { id: "new", film: { ...halogen, director: "Ines Varga" }, watchedOn: "2026-03-02", loggedAt: NOW, rating: 4, text: "Bright." };
    expect(outcome).toEqual({ ok: true, log: kept, shown: { everyoneScore: 3.9, everyoneFromTmdb: false, ratingCount: 12, counted: true, scored: true } });
    expect(store.read()).toEqual([log("a"), kept]);
    expect(await store.kept()).toBe(true);
    expect(keeper.stored).toEqual([log("a"), kept]);
    // The server is asked about the film by our id, and is not sent the log's id or dates.
    expect(sent).toEqual([{ filmId: "tmdb-2", rating: 4, text: " Bright. ", versionNote: "", where: "", watchedWith: "", didNotFinish: false, onlyMe: false, spoilers: false }]);
  });

  it("keeps nothing when the server refuses the log, and gives its line", async () => {
    const keeper = fakeKeeper([log("a")]);
    const store = createLogStore(keeper, undefined, async () => ({ ok: false, message: "Pick a rating." }));
    expect(await store.add(typed)).toEqual({ ok: false, reason: "Pick a rating." });
    await store.ready();
    expect(store.read()).toEqual([log("a")]);
    expect(keeper.saves).toEqual([]);
  });

  it("always says the browser keeps the log, is never failed, and never has a log on its way", async () => {
    const store = createLogStore(fakeKeeper());
    expect(store.keptIn()).toBe("browser");
    expect(store.status()).toBe("loading");
    expect(store.isSaving()).toBe(false);
    await store.ready();
    expect(store.status()).toBe("ready");
  });
});

describe("writing a review on a log this browser keeps", () => {
  it("keeps the log with the words, checked as the account's route checks them", async () => {
    const keeper = fakeKeeper([log("a"), log("b", halogen, { spoilers: true, onlyMe: true, text: "Before." })]);
    const store = createLogStore(keeper);

    const written = await store.writeReview("b", { text: "  The lamp is the film.  ", spoilers: false, onlyMe: false });
    expect(written).toEqual({ ok: true, log: log("b", halogen, { text: "The lamp is the film." }) });
    expect(keeper.stored).toEqual([log("a"), log("b", halogen, { text: "The lamp is the film." })]);
    expect(keeper.announced).toBe(1);
  });

  it("keeps nothing for a log it does not have, or for words that are too long", async () => {
    const keeper = fakeKeeper([log("a")]);
    const store = createLogStore(keeper);

    expect((await store.writeReview("z", { text: "Words.", spoilers: false, onlyMe: false })).ok).toBe(false);
    expect((await store.writeReview("a", { text: "a".repeat(10_001), spoilers: false, onlyMe: false })).ok).toBe(false);
    expect(keeper.saves).toEqual([]);
  });

  it("says so when the browser refuses to keep it", async () => {
    const keeper = fakeKeeper([log("a")]);
    const store = createLogStore(keeper);
    await store.ready();
    keeper.failSave = true;

    expect(await store.writeReview("a", { text: "Words.", spoilers: false, onlyMe: false })).toEqual({ ok: false, reason: "Your review didn’t save. Try again." });
  });
});

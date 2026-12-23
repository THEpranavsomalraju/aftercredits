import { describe, expect, it } from "vitest";
import { askWords, deletedWords, movedWords, movingWords, noneMovedWords, stoppedWords } from "./move-words";

const plain = (text: string) => text.replaceAll("\u00a0", " ");

describe("what the card says", () => {
  it("asks with the count and the newest watch day, and never says whose the logs are", () => {
    expect(plain(askWords(312, "2026-01-02"))).toBe(
      "This browser holds 312 logs from before accounts kept them. The newest was watched on 2 January 2026. If they’re yours, add them to your account.",
    );
    expect(plain(askWords(1))).toBe("This browser holds 1 log from before accounts kept them. If it’s yours, add it to your account.");
    expect(plain(askWords(20000))).toContain("20,000 logs");
  });

  it("says how far the adding is", () => {
    expect(movingWords(0, null)).toBe("Reading this browser’s logs.");
    expect(movingWords(1050, 2312)).toBe("Adding 1,050 of 2,312 to your account.");
  });

  it("says a part that was not saved with its count, and where it still is", () => {
    expect(plain(stoppedWords(260, 52))).toBe("260 added to your account. 52 logs didn’t save. They’re still in this browser.");
    expect(plain(stoppedWords(0, 1))).toBe("1 log didn’t save. It’s still in this browser.");
    expect(stoppedWords(null, 3)).toBe("Your log didn’t load, so this stopped. Nothing in this browser was changed.");
  });

  const none = { added: 0, alreadyThere: 0, notNow: 0, elsewhere: 0, differ: 0, cannot: 0 };

  it("says each heading that has any, once, and never calls a log that may be added later one that can't be", () => {
    expect(movedWords({ ...none, added: 300, alreadyThere: 12, cannot: 3 })).toBe("300 added to your account. 12 were already there. 3 can’t be added and stay in this browser.");
    expect(movedWords({ ...none, alreadyThere: 1, cannot: 1 })).toBe("1 was already there. 1 can’t be added and stays in this browser.");
    expect(movedWords({ ...none, added: 2 })).toBe("2 added to your account.");
    expect(movedWords({ ...none, added: 60 })).toBe("60 added to your account.");
    expect(movedWords({ ...none, added: 1, notNow: 5 })).toBe("1 added to your account. 5 couldn’t be added this time and stay in this browser.");
    expect(movedWords({ ...none, added: 1, differ: 2 })).toBe("1 added to your account. 2 differ from the logs your account has, and stay in this browser.")
    expect(movedWords({ ...none, added: 1, differ: 1 })).toBe("1 added to your account. 1 differs from the log your account has, and stays in this browser.");
  });

  it("says a log is in another account, and nothing about that account", () => {
    expect(movedWords({ ...none, added: 1, elsewhere: 1 })).toBe("1 added to your account. 1 is already in another account and stays in this browser.");
    expect(noneMovedWords({ ...none, elsewhere: 2 })).toBe("These logs are already in another account. They stay in this browser.");
    expect(noneMovedWords({ ...none, elsewhere: 1 })).toBe("This log is already in another account. It stays in this browser.");
    expect(noneMovedWords({ ...none, elsewhere: 1, cannot: 1 })).toBe("1 is already in another account and stays in this browser. 1 can’t be added and stays in this browser.");
  });

  it("says what is left after the copy is deleted, and when none was added", () => {
    expect(deletedWords(0)).toBe("The copy in this browser is deleted.");
    expect(deletedWords(2)).toBe("The copy in this browser is deleted, except 2 that aren’t in your account.");
    expect(deletedWords(1)).toBe("The copy in this browser is deleted, except 1 that isn’t in your account.");
    expect(noneMovedWords({ ...none, notNow: 2 })).toBe("2 couldn’t be added this time and stay in this browser.");
    expect(noneMovedWords({ ...none, cannot: 2 })).toBe("2 can’t be added and stay in this browser.");
  });
});

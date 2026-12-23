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

  it("says what was added, what was there already and what could not be added", () => {
    expect(movedWords({ added: 300, alreadyThere: 12, cannot: 3 })).toBe("300 added to your account. 12 were already there. 3 couldn’t be added and stay in this browser.");
    expect(movedWords({ added: 0, alreadyThere: 1, cannot: 1 })).toBe("1 was already there. 1 couldn’t be added and stays in this browser.");
    expect(movedWords({ added: 2, alreadyThere: 0, cannot: 0 })).toBe("2 added to your account.");
  });

  it("says what is left after the copy is deleted, and when none could be added", () => {
    expect(deletedWords(0)).toBe("The copy in this browser is deleted.");
    expect(deletedWords(2)).toBe("The copy in this browser is deleted, except 2 that couldn’t be added.");
    expect(noneMovedWords(2)).toBe("None could be added to your account. They stay in this browser.");
    expect(noneMovedWords(1)).toBe("It couldn’t be added to your account. It stays in this browser.");
  });
});

import { describe, expect, it } from "vitest";
import { parseHideScores } from "@/lib/preferences/hide-scores";

describe("parseHideScores", () => {
  it("is on only for the value we set", () => {
    expect(parseHideScores("on")).toBe(true);
  });

  it("is off when there is no cookie", () => {
    expect(parseHideScores(undefined)).toBe(false);
  });

  it("is off for anything unexpected", () => {
    for (const value of ["", "off", "ON", "true", "1", " on", "on;x", null, 1, true, {}]) {
      expect(parseHideScores(value)).toBe(false);
    }
  });
});

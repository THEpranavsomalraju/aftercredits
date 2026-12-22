import { describe, expect, it } from "vitest";
import { nextTabIndex } from "@/lib/tabs";

describe("nextTabIndex", () => {
  it("moves right and left by one", () => {
    expect(nextTabIndex(0, "ArrowRight", 3)).toBe(1);
    expect(nextTabIndex(2, "ArrowLeft", 3)).toBe(1);
  });

  it("wraps around at both ends", () => {
    expect(nextTabIndex(2, "ArrowRight", 3)).toBe(0);
    expect(nextTabIndex(0, "ArrowLeft", 3)).toBe(2);
  });

  it("jumps to the first and last tab", () => {
    expect(nextTabIndex(1, "Home", 3)).toBe(0);
    expect(nextTabIndex(1, "End", 3)).toBe(2);
  });

  it("ignores other keys", () => {
    expect(nextTabIndex(1, "a", 3)).toBe(1);
  });
});

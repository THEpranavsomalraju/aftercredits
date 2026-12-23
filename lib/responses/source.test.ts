import { afterEach, describe, expect, it, vi } from "vitest";
import { demoLogs } from "@/lib/demo/logs";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { getThanksForMine } from "./source";

afterEach(() => vi.unstubAllEnvs());

describe("getThanksForMine", () => {
  it("has thanks only for the reader's own logs, never for someone else's review", async () => {
    const thanks = await getThanksForMine();
    const mine = demoLogs.map((log) => log.id);
    expect(Object.keys(thanks).length).toBeGreaterThan(0);
    expect(Object.keys(thanks).every((id) => mine.includes(id))).toBe(true);
    expect(demoReviews.some((review) => review.id in thanks)).toBe(false);
  });

  it("names made-up people, each once on a review", async () => {
    const known = demoPeople.map((person) => person.name);
    for (const names of Object.values(await getThanksForMine())) {
      expect(names.every((name) => known.includes(name))).toBe(true);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("has nothing on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await getThanksForMine()).toEqual({});
  });
});

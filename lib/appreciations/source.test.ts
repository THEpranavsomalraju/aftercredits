import { afterEach, describe, expect, it, vi } from "vitest";
import { demoLogs } from "@/lib/demo/logs";
import { demoReviews } from "@/lib/demo/reviews";
import { getSaidAboutMine } from "./source";

afterEach(() => vi.unstubAllEnvs());

describe("getSaidAboutMine", () => {
  it("has totals only for the reader's own logs, never for someone else's review", async () => {
    const said = await getSaidAboutMine();
    const mine = demoLogs.map((log) => log.id);
    expect(Object.keys(said).length).toBeGreaterThan(0);
    expect(Object.keys(said).every((id) => mine.includes(id))).toBe(true);
    expect(demoReviews.some((review) => review.id in said)).toBe(false);
  });

  it("has nothing on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await getSaidAboutMine()).toEqual({});
  });
});

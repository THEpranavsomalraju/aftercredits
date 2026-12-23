import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { totalRatings } from "./breakdown";
import { getScoreBreakdown } from "./source";

const film = (id: string) => demoFilms.find((one) => one.id === id)!;

afterEach(() => vi.unstubAllEnvs());

describe("getScoreBreakdown", () => {
  it("gives nothing on the live site, so no made-up numbers ship", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await getScoreBreakdown(film("orbit"))).toBeNull();
  });

  it("gives nothing for a film nobody has rated here, so no spread of ratings is made up for it", async () => {
    expect(await getScoreBreakdown({ ...film("orbit"), everyoneScore: 0, ratingCount: 0 })).toBeNull();
  });

  it("has as many ratings as the film says it has", async () => {
    for (const one of demoFilms) {
      const breakdown = await getScoreBreakdown(one);
      expect(totalRatings(breakdown!.ratings)).toBe(one.ratingCount);
    }
  });

  it("marks the viewer's own rating and the people they follow, each on a bar that has them", async () => {
    const breakdown = (await getScoreBreakdown(film("orbit")))!;
    expect(breakdown.yours).toBe(5);
    expect(breakdown.following.map(({ name, rating }) => [name, rating])).toEqual([
      ["marlowe", 5],
      ["reelgrief", 4.5],
    ]);
    for (const { rating } of breakdown.following) {
      expect(breakdown.ratings.find((one) => one.rating === rating)!.count).toBeGreaterThan(0);
    }
  });

  it("leaves the viewer's rating out for a film they have not rated", async () => {
    expect((await getScoreBreakdown(film("kite")))!.yours).toBeUndefined();
    // Low Tide Motel is in the demo log as not finished, with no rating.
    const motel = (await getScoreBreakdown(film("motel")))!;
    expect(motel.yours).toBeUndefined();
    expect(motel.didNotFinish).toBeGreaterThanOrEqual(1);
  });
});

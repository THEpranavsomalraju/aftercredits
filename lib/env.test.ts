import { describe, expect, it } from "vitest";
import { isLiveSite } from "@/lib/env";

describe("isLiveSite", () => {
  it("is true on the Vercel production site", () => {
    expect(isLiveSite({ VERCEL_ENV: "production", NODE_ENV: "production" })).toBe(true);
  });

  it("is false on a Vercel preview link, even though it is a production build", () => {
    expect(isLiveSite({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe(false);
  });

  it("is false on a laptop running the dev server", () => {
    expect(isLiveSite({ NODE_ENV: "development" })).toBe(false);
  });

  it("is true for a production build outside Vercel", () => {
    expect(isLiveSite({ NODE_ENV: "production" })).toBe(true);
  });
});

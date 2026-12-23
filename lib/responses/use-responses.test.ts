import { beforeEach, expect, it, vi } from "vitest";
import { useResponse } from "./use-responses";

// There is no browser here, so the store is read straight away.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useSyncExternalStore: (_: unknown, read: () => unknown) => read(),
}));
vi.mock("@/lib/saved/use-saved", () => ({ useInBrowser: () => true }));

const profile = vi.hoisted(() => ({ status: "loading", details: null as { username: string } | null }));
vi.mock("@/lib/profile/use-profile", () => ({ useMyProfile: () => profile }));

const store = { read: () => [], subscribe: () => () => {}, write: vi.fn() };
const review = { id: "r1", author: "mara" };

beforeEach(() => store.write.mockReset());

it.each([
  ["the profile is loading", "loading", null, false, false],
  ["the profile did not load", "failed", null, false, false],
  ["the reader wrote it", "ready", { username: "mara" }, false, true],
  ["someone else wrote it", "ready", { username: "ben" }, true, false],
  ["the reader has no username", "ready", null, true, false],
])("a review can be answered or not when %s", (_, status, details, allowed, own) => {
  Object.assign(profile, { status, details });
  const answer = useResponse(review, store);
  answer.say("thanks");
  expect(answer.allowed).toBe(allowed);
  expect(answer.own).toBe(own);
  expect(store.write).toHaveBeenCalledTimes(allowed ? 1 : 0);
});

it("writes “Not for me” with the writer it is about", () => {
  Object.assign(profile, { status: "ready", details: null });
  useResponse(review, store).say("less");
  expect(store.write).toHaveBeenCalledWith([{ reviewId: "r1", kind: "less", writer: "mara" }]);
});

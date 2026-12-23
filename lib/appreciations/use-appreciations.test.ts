import { beforeEach, expect, it, vi } from "vitest";
import { useAppreciations } from "./use-appreciations";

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
  ["the profile is loading", "loading", null, false],
  ["the profile did not load", "failed", null, false],
  ["the reader wrote it", "ready", { username: "mara" }, false],
  ["someone else wrote it", "ready", { username: "ben" }, true],
  ["the reader has no username", "ready", null, true],
])("a review can be marked or not when %s", (_, status, details, allowed) => {
  Object.assign(profile, { status, details });
  const { allowed: answer, toggle } = useAppreciations(review, store);
  toggle("changed");
  expect(answer).toBe(allowed);
  expect(store.write).toHaveBeenCalledTimes(allowed ? 1 : 0);
});

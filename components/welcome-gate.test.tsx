import { expect, it, vi } from "vitest";
import { WelcomeGate } from "./welcome-gate";

// There is no browser here, so the gate's effect runs straight away. tests/account runs it in a real one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => void) => effect(),
}));

const page = vi.hoisted(() => ({ path: "/", search: "", needsUsername: true, replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => page.path,
  useSearchParams: () => new URLSearchParams(page.search),
  useRouter: () => ({ replace: page.replace }),
}));
vi.mock("@/lib/profile/use-profile", () => ({ useMyProfile: () => ({ needsUsername: page.needsUsername }) }));

it.each([
  ["/", "", "/welcome"],
  ["/films", "sort=newest&q=pears", "/welcome?next=%2Ffilms%3Fsort%3Dnewest%26q%3Dpears"],
])("sends a person with no username from %s?%s to %s", (path, search, welcome) => {
  Object.assign(page, { path, search });
  WelcomeGate();
  expect(page.replace).toHaveBeenLastCalledWith(welcome);
});

it("leaves everyone else where they are, also while that is not known", () => {
  page.replace.mockReset();
  page.needsUsername = false;
  WelcomeGate();
  expect(page.replace).not.toHaveBeenCalled();
});

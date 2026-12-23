import { beforeEach, expect, it, vi } from "vitest";
import { WelcomeGate } from "./welcome-gate";

// The gate only decides one thing: whether to send this person to the welcome step, and with which page to come back to.
// There is no browser here, so its effect runs straight away. tests/account runs the real thing in a real browser.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (effect: () => void) => effect(),
}));

const page = vi.hoisted(() => ({ path: "/", search: "", needsUsername: false, replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => page.path,
  useSearchParams: () => new URLSearchParams(page.search),
  useRouter: () => ({ replace: page.replace }),
}));
vi.mock("@/lib/profile/use-profile", () => ({ useMyProfile: () => ({ needsUsername: page.needsUsername }) }));

beforeEach(() => {
  Object.assign(page, { path: "/", search: "", needsUsername: true });
  page.replace.mockReset();
});

it("sends a person with no username to the welcome step, with the page they were going to", () => {
  Object.assign(page, { path: "/films", search: "sort=newest&q=pears" });
  expect(WelcomeGate()).toBeNull();
  expect(page.replace).toHaveBeenCalledExactlyOnceWith("/welcome?next=%2Ffilms%3Fsort%3Dnewest%26q%3Dpears");
});

it("adds nothing to the address when they were going home", () => {
  WelcomeGate();
  expect(page.replace).toHaveBeenCalledExactlyOnceWith("/welcome");
});

it("leaves everyone else where they are", () => {
  // needsUsername is also false while the profile is loading, and when the database could not be asked.
  page.needsUsername = false;
  WelcomeGate();
  expect(page.replace).not.toHaveBeenCalled();
});

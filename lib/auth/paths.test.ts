import { describe, expect, it } from "vitest";
import { welcomePath, afterWelcomePath, isPublicPath, isVisitorPagesPath, joinAddress, safeNextPath, visitorPagePath } from "./paths";

describe("isPublicPath", () => {
  it("lets signed-out visitors reach the join page and the sign-in routes", () => {
    expect(isPublicPath("/join")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/auth/sign-out")).toBe(true);
  });

  it("lets a person who forgot their password open the emailed link and the screen it ends on", () => {
    expect(isPublicPath("/auth/recover")).toBe(true);
    expect(isPublicPath("/join/new-password")).toBe(true);
  });

  it("lets signed-out visitors read what we promise", () => {
    expect(isPublicPath("/promises")).toBe(true);
    expect(isPublicPath("/privacy")).toBe(true);
    expect(isPublicPath("/terms")).toBe(true);
  });

  it("lets signed-out visitors see their film history before joining", () => {
    expect(isPublicPath("/try")).toBe(true);
  });

  it("lets signed-out visitors ask for a person's picture, which their public page shows, and for nothing else under /api", () => {
    expect(isPublicPath("/api/v1/people/mara/picture")).toBe(true);
    for (const path of [
      "/api/v1/people/mara",
      "/api/v1/people/mara/picture/extra",
      "/api/v1/people/mara/logs",
      "/api/v1/people/mara/x/picture",
      "/api/v1/people/picture",
      "/api/v1/me/profile/picture",
      "/api/v1/admin/people/mara/picture/remove",
      "/api/v2/people/mara/picture",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });

  it("protects everything else", () => {
    for (const path of ["/", "/films", "/profile", "/join/extra", "/promises/extra", "/privacy/extra", "/terms/extra", "/try/extra", "/import", "/api/v1/films", "/auth/other"]) {
      expect(isPublicPath(path)).toBe(false);
    }
  });
});

describe("safeNextPath", () => {
  it("keeps paths on our site, with their query", () => {
    expect(safeNextPath("/films")).toBe("/films");
    expect(safeNextPath("/films?sort=newest")).toBe("/films?sort=newest");
  });

  it("falls back to home when there is nothing to go back to", () => {
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath("")).toBe("/");
  });

  it("refuses links to other websites", () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "evil.example", "//["]) {
      expect(safeNextPath(next)).toBe("/");
    }
  });

  it("refuses links that turn into another website once a browser drops the tab or line break", () => {
    for (const next of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\\evil.example"]) {
      expect(new URL(next, "https://ours.example").host).toBe("evil.example");
      expect(safeNextPath(next)).toBe("/");
      expect(afterWelcomePath(next)).toBe("/");
    }
  });

  it("does not loop back to the sign-in pages", () => {
    expect(safeNextPath("/join")).toBe("/");
    expect(safeNextPath("/join?next=%2Ffilms")).toBe("/");
    expect(safeNextPath("/auth/callback")).toBe("/");
    expect(safeNextPath("/auth/recover?token_hash=one-time")).toBe("/");
    expect(safeNextPath("/join/new-password")).toBe("/");
  });
});

describe("welcomePath", () => {
  it("is the plain address when there is nowhere else to go", () => {
    expect(welcomePath(null)).toBe("/welcome");
    expect(welcomePath("/")).toBe("/welcome");
  });

  it("carries the page the person was going to", () => {
    expect(welcomePath("/import")).toBe("/welcome?next=%2Fimport");
    expect(welcomePath("/films?sort=newest")).toBe("/welcome?next=%2Ffilms%3Fsort%3Dnewest");
  });

  it("does not wrap the welcome step in itself", () => {
    expect(welcomePath("/welcome")).toBe("/welcome");
    expect(welcomePath("/welcome?next=%2Fimport")).toBe("/welcome?next=%2Fimport");
  });

  it("never carries another website", () => {
    expect(welcomePath("//evil.com")).toBe("/welcome");
    expect(welcomePath("https://evil.com")).toBe("/welcome");
  });

  it("keeps the welcome step behind sign-in", () => {
    expect(isPublicPath("/welcome")).toBe(false);
  });
});

describe("afterWelcomePath", () => {
  it("ends on Home when sign-in carried no page", () => {
    expect(afterWelcomePath(null)).toBe("/");
    expect(afterWelcomePath("")).toBe("/");
    expect(afterWelcomePath("/")).toBe("/");
  });

  it("goes back to the page the person was sent to sign in from", () => {
    expect(afterWelcomePath("/films/pears")).toBe("/films/pears");
    expect(afterWelcomePath("/films?sort=newest")).toBe("/films?sort=newest");
  });

  it("goes to the import screen for a person holding a file from the history page", () => {
    expect(afterWelcomePath(null, true)).toBe("/import");
    // "Sign in to keep these films" asks for the import screen itself.
    expect(afterWelcomePath("/import", true)).toBe("/import");
    expect(afterWelcomePath("/import")).toBe("/import");
  });

  it("puts the page the person was going to ahead of a held file", () => {
    expect(afterWelcomePath("/films/pears", true)).toBe("/films/pears");
  });

  it("never sends the person back to the welcome step or to another website", () => {
    expect(afterWelcomePath("/welcome")).toBe("/");
    expect(afterWelcomePath("/welcome?next=%2Fwelcome")).toBe("/");
    expect(afterWelcomePath("/welcome", true)).toBe("/");
    expect(afterWelcomePath("//evil.com")).toBe("/");
    expect(afterWelcomePath("https://evil.com/films")).toBe("/");
    expect(afterWelcomePath("/\\evil.com")).toBe("/");
  });
});

describe("visitorPagePath", () => {
  it("opens a person's page and one of their lists to a signed-out visitor, at either address", () => {
    expect(visitorPagePath("/@mara")).toBe("/visitor/people/mara");
    expect(visitorPagePath("/people/mara")).toBe("/visitor/people/mara");
    expect(visitorPagePath("/@mara/lists/0b1f")).toBe("/visitor/people/mara/lists/0b1f");
    expect(visitorPagePath("/people/mara/lists/0b1f")).toBe("/visitor/people/mara/lists/0b1f");
    // Whatever is typed for the name is the page's to refuse, with its one not-found.
    expect(visitorPagePath("/@Mara_K")).toBe("/visitor/people/Mara_K");
    expect(visitorPagePath("/@%2e%2e")).toBe("/visitor/people/%2e%2e");
  });

  it("opens nothing else under a person, and nothing that is not a person", () => {
    const closed = [
      "/@mara/log",
      "/@mara/shared",
      "/people/mara/log",
      "/people/mara/shared",
      "/@mara/lists",
      "/@mara/lists/",
      "/@mara/lists/0b1f/films",
      "/@mara/",
      "/@mara/anything",
      "/@",
      "/@/lists/0b1f",
      "/people",
      "/people/",
      "/profile",
      "/profile/following",
      "/",
      "/films/@mara",
      "/api/v1/people/mara",
      "/api/v1/people/mara/lists",
      "/reviews/0b1f",
      "/lists/0b1f",
      "/visitor/people/mara",
    ];
    for (const path of closed) expect(visitorPagePath(path), path).toBeNull();
  });

  it("is not a public path: a person's page is handed over by the gate, not let through", () => {
    for (const path of ["/@mara", "/people/mara", "/visitor/people/mara", "/visitor"]) expect(isPublicPath(path), path).toBe(false);
  });
});

describe("isVisitorPagesPath", () => {
  it("is true for the folder the visitors' pages live in, and for nothing that only starts like it", () => {
    for (const path of ["/visitor", "/visitor/", "/visitor/people/mara", "/visitor/people/mara/lists/0b1f"]) expect(isVisitorPagesPath(path), path).toBe(true);
    for (const path of ["/visitors", "/visitor-pages", "/@visitor", "/people/visitor", "/"]) expect(isVisitorPagesPath(path), path).toBe(false);
  });
});

describe("joinAddress", () => {
  it("leads to sign-in and back to the page", () => {
    expect(joinAddress("/@mara")).toBe("/join?next=%2F%40mara");
    expect(safeNextPath(new URL(joinAddress("/@mara"), "https://site.invalid").searchParams.get("next"))).toBe("/@mara");
  });

  it("never carries another website, or the sign-in pages themselves", () => {
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/join", "/auth/callback", ""]) expect(joinAddress(next), next).toBe("/join");
  });
});

describe("safeNextPath, for a person's page", () => {
  it("keeps the address of a person's page, so Follow comes back to it", () => {
    for (const next of ["/@mara", "/@mara/lists/0b1f", "/people/mara"]) expect(safeNextPath(next)).toBe(next);
  });

  it("refuses an address made to look like one", () => {
    for (const next of ["//@mara", "/\\@mara", "@mara", "https://evil.example/@mara", "/\t/evil.example/@mara"]) expect(safeNextPath(next), next).toBe("/");
  });
});

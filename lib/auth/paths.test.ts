import { describe, expect, it } from "vitest";
import { afterSignInPath, afterWelcomePath, isPublicPath, safeNextPath } from "./paths";

describe("isPublicPath", () => {
  it("lets signed-out visitors reach the join page and the sign-in routes", () => {
    expect(isPublicPath("/join")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/auth/sign-out")).toBe(true);
  });

  it("lets signed-out visitors read what we promise", () => {
    expect(isPublicPath("/promises")).toBe(true);
  });

  it("lets signed-out visitors see their film history before joining", () => {
    expect(isPublicPath("/try")).toBe(true);
  });

  it("protects everything else", () => {
    for (const path of ["/", "/films", "/profile", "/join/extra", "/promises/extra", "/try/extra", "/import", "/api/v1/films", "/auth/other"]) {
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
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "evil.example"]) {
      expect(safeNextPath(next)).toBe("/");
    }
  });

  it("does not loop back to the sign-in pages", () => {
    expect(safeNextPath("/join")).toBe("/");
    expect(safeNextPath("/auth/callback")).toBe("/");
  });
});

describe("afterSignInPath", () => {
  it("ends sign-in on the welcome step", () => {
    expect(afterSignInPath(null)).toBe("/welcome");
    expect(afterSignInPath("/")).toBe("/welcome");
  });

  it("carries the page the person was going to", () => {
    expect(afterSignInPath("/import")).toBe("/welcome?next=%2Fimport");
    expect(afterSignInPath("/films?sort=newest")).toBe("/welcome?next=%2Ffilms%3Fsort%3Dnewest");
  });

  it("does not wrap the welcome step in itself", () => {
    expect(afterSignInPath("/welcome")).toBe("/welcome");
    expect(afterSignInPath("/welcome?next=%2Fimport")).toBe("/welcome?next=%2Fimport");
  });

  it("never carries another website", () => {
    expect(afterSignInPath("//evil.com")).toBe("/welcome");
    expect(afterSignInPath("https://evil.com")).toBe("/welcome");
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

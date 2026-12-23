import { describe, expect, it } from "vitest";
import { bareAddress, readLink } from "./link";

describe("reading a link", () => {
  it("takes an https address, and adds https:// when it was left out", () => {
    expect(readLink("https://example.com/films?page=2")).toBe("https://example.com/films?page=2");
    expect(readLink("  example.com/films ")).toBe("https://example.com/films");
    expect(readLink("HTTPS://Example.com")).toBe("https://example.com/");
  });

  it("refuses anything that is not https", () => {
    for (const typed of ["http://example.com", "ftp://example.com", "javascript:alert(1)", "javascript://example.com/%0aalert(1)", "data:text/html,hi", "//example.com:x"]) {
      expect(readLink(typed), typed).toBeNull();
    }
  });

  it("refuses a name or password in front of the site, and mail addresses", () => {
    expect(readLink("https://example.com@other.com")).toBeNull();
    expect(readLink("https://me:secret@example.com")).toBeNull();
    expect(readLink("me@example.com")).toBeNull();
    expect(readLink("mailto:me@example.com")).toBeNull();
  });

  it("refuses text that is not an address", () => {
    for (const typed of ["", "   ", "my blog", "blog", "https://", "localhost", "https://localhost:3000"]) {
      expect(readLink(typed), typed).toBeNull();
    }
  });

  it("shows a name in look-alike letters in its plain form", () => {
    // The first letter is a Cyrillic "а".
    expect(readLink("https://\u0430pple.com")).toBe("https://xn--pple-43d.com/");
  });
});

describe("the address as shown", () => {
  it("leaves out https:// and a last slash", () => {
    expect(bareAddress("https://example.com/")).toBe("example.com");
    expect(bareAddress("https://example.com/films/")).toBe("example.com/films");
  });
});

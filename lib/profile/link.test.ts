import { describe, expect, it } from "vitest";
import { PROFILE_LINK_MAX_CHARS } from "@/lib/config";
import { checkLink, LINK_REASONS, linkProblem, profileLinkSchema, shownLink } from "./link";

describe("the link on a profile", () => {
  it("is fine left empty", () => {
    expect(checkLink("")).toEqual({ ok: true, link: "" });
    expect(checkLink("   ")).toEqual({ ok: true, link: "" });
  });

  it("takes an https address and keeps it whole", () => {
    expect(checkLink("https://mara.example/writing?page=2#latest")).toEqual({
      ok: true,
      link: "https://mara.example/writing?page=2#latest",
    });
    expect(checkLink("  https://mara.example  ")).toEqual({ ok: true, link: "https://mara.example/" });
  });

  it("takes an address typed without https:// as an https one", () => {
    expect(checkLink("mara.example/writing")).toEqual({ ok: true, link: "https://mara.example/writing" });
    expect(checkLink("www.mara.example")).toEqual({ ok: true, link: "https://www.mara.example/" });
  });

  it("refuses every scheme but https, and says so", () => {
    for (const typed of [
      "http://mara.example",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "mailto:mara@mara.example",
      "ftp://mara.example/file",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
    ]) {
      expect(linkProblem(typed), typed).toBe(LINK_REASONS.notHttps);
    }
  });

  it("refuses a sign-in part before the host, which can dress one site up as another", () => {
    expect(linkProblem("https://mara.example@elsewhere.example")).toBe(LINK_REASONS.signIn);
    expect(linkProblem("https://name:word@mara.example")).toBe(LINK_REASONS.signIn);
    expect(linkProblem("mara@mara.example")).toBe(LINK_REASONS.signIn);
  });

  it("refuses what is not a web address", () => {
    for (const typed of ["my blog", "https://", "https://localhost", "blog", "https://mara.example/a b", "https://.example"]) {
      expect(linkProblem(typed), typed).toBe(LINK_REASONS.notAnAddress);
    }
  });

  it("refuses a link that is too long", () => {
    const start = "https://mara.example/";
    expect(linkProblem(start + "a".repeat(PROFILE_LINK_MAX_CHARS - start.length))).toBeNull();
    expect(linkProblem(start + "a".repeat(PROFILE_LINK_MAX_CHARS - start.length + 1))).toBe(LINK_REASONS.tooLong);
  });

  it("is one schema the server can reuse, with the same reasons", () => {
    expect(profileLinkSchema.parse("mara.example")).toBe("https://mara.example/");
    expect(profileLinkSchema.parse("")).toBe("");
    const refused = profileLinkSchema.safeParse("http://mara.example");
    expect(refused.success).toBe(false);
    expect(refused.error?.issues[0].message).toBe(LINK_REASONS.notHttps);
  });

  it("gives back a link that passes the check unchanged, so a kept link reads back the same", () => {
    const kept = profileLinkSchema.parse("mara.example/writing/");
    expect(profileLinkSchema.parse(kept)).toBe(kept);
  });
});

describe("a link as it is shown", () => {
  it("is the host and path with no scheme and no slash left hanging", () => {
    expect(shownLink("https://mara.example/")).toBe("mara.example");
    expect(shownLink("https://mara.example/writing/")).toBe("mara.example/writing");
    expect(shownLink("https://www.mara.example/writing?page=2")).toBe("www.mara.example/writing?page=2");
  });

  it("is empty for no link", () => {
    expect(shownLink("")).toBe("");
  });

  it("can be typed back in and gives the same link", () => {
    const kept = "https://mara.example/writing";
    expect(checkLink(shownLink(kept))).toEqual({ ok: true, link: kept });
  });
});

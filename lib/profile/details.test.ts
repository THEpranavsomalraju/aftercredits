import { describe, expect, it } from "vitest";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS, PROFILE_LINK_MAX_CHARS, PRONOUNS_MAX_CHARS } from "@/lib/config";
import { initialOf, linkProblem, parseProfileDetails, profileDetailsSchema } from "./details";
import { LINK_REASON } from "./link";

const mara = {
  username: "mara",
  displayName: "Mara Okafor",
  about: "Slow films, long takes.",
  pronouns: "she/her",
  link: "https://example.com/mara",
  showCounts: true,
};

describe("profile details", () => {
  it("takes a username, a name and an about line", () => {
    expect(profileDetailsSchema.parse(mara)).toEqual(mara);
  });

  it("takes an empty about line, but needs it to be there", () => {
    expect(profileDetailsSchema.parse({ ...mara, about: "" }).about).toBe("");
    expect(profileDetailsSchema.safeParse({ username: "mara", displayName: "Mara" }).success).toBe(false);
  });

  it("keeps the name and the about line on one line with no spare spaces", () => {
    const kept = profileDetailsSchema.parse({ ...mara, username: " Mara ", displayName: "  Mara \n Okafor ", about: "Slow films,\n\nlong  takes. " });
    expect(kept).toEqual(mara);
  });

  it("refuses a name that is empty or only spaces", () => {
    expect(profileDetailsSchema.safeParse({ ...mara, displayName: "" }).success).toBe(false);
    expect(profileDetailsSchema.safeParse({ ...mara, displayName: " \n " }).success).toBe(false);
  });

  it("refuses a name or an about line that is too long", () => {
    expect(profileDetailsSchema.safeParse({ ...mara, displayName: "a".repeat(DISPLAY_NAME_MAX_CHARS) }).success).toBe(true);
    expect(profileDetailsSchema.safeParse({ ...mara, displayName: "a".repeat(DISPLAY_NAME_MAX_CHARS + 1) }).success).toBe(false);
    expect(profileDetailsSchema.safeParse({ ...mara, about: "a".repeat(PROFILE_ABOUT_MAX_CHARS) }).success).toBe(true);
    expect(profileDetailsSchema.safeParse({ ...mara, about: "a".repeat(PROFILE_ABOUT_MAX_CHARS + 1) }).success).toBe(false);
  });

  it("starts with no pronouns, no link, and the counts showing", () => {
    const kept = profileDetailsSchema.parse({ username: "mara", displayName: "Mara", about: "" });
    expect(kept).toMatchObject({ pronouns: "", link: "", showCounts: true });
  });

  it("keeps pronouns in the person's own words, up to the limit", () => {
    expect(profileDetailsSchema.parse({ ...mara, pronouns: "  they /  them " }).pronouns).toBe("they / them");
    expect(profileDetailsSchema.safeParse({ ...mara, pronouns: "a".repeat(PRONOUNS_MAX_CHARS) }).success).toBe(true);
    expect(profileDetailsSchema.safeParse({ ...mara, pronouns: "a".repeat(PRONOUNS_MAX_CHARS + 1) }).success).toBe(false);
  });

  it("keeps an https link, and refuses any other kind with a reason", () => {
    expect(profileDetailsSchema.parse({ ...mara, link: " example.com " }).link).toBe("https://example.com/");
    expect(profileDetailsSchema.parse({ ...mara, link: "  " }).link).toBe("");
    expect(profileDetailsSchema.safeParse({ ...mara, link: "javascript:alert(1)" }).success).toBe(false);
    expect(linkProblem("http://example.com")).toBe(LINK_REASON);
    expect(linkProblem(`https://example.com/${"a".repeat(PROFILE_LINK_MAX_CHARS)}`)).toMatch(/or fewer/);
    expect(linkProblem("")).toBeNull();
  });

  it("refuses a username that breaks the username rules", () => {
    expect(profileDetailsSchema.safeParse({ ...mara, username: "admin" }).success).toBe(false);
    expect(profileDetailsSchema.safeParse({ ...mara, username: "m k" }).success).toBe(false);
  });
});

describe("reading a kept profile back", () => {
  it("reads what was kept", () => {
    expect(parseProfileDetails(JSON.stringify(mara))).toEqual(mara);
  });

  it("reads a profile kept before pronouns, links and the counts switch existed", () => {
    const old = { username: "mara", displayName: "Mara Okafor", about: "" };
    expect(parseProfileDetails(JSON.stringify(old))).toEqual({ ...old, pronouns: "", link: "", showCounts: true });
  });

  it("never reads back a link that is not https", () => {
    expect(parseProfileDetails(JSON.stringify({ ...mara, link: "javascript:alert(1)" }))).toBeNull();
  });

  it("reads damaged text, or a profile that breaks a rule, as no profile", () => {
    expect(parseProfileDetails("{not json")).toBeNull();
    expect(parseProfileDetails("null")).toBeNull();
    expect(parseProfileDetails("[]")).toBeNull();
    expect(parseProfileDetails(JSON.stringify({ ...mara, username: "admin" }))).toBeNull();
  });
});

describe("the initial for a person's mark", () => {
  it("is the first character of the name, as a capital", () => {
    expect(initialOf("mara")).toBe("M");
    expect(initialOf("  élodie")).toBe("É");
  });

  it("keeps a character made of two halves whole", () => {
    expect(initialOf("𝓜ara")).toBe("𝓜");
  });

  it("is empty for an empty name", () => {
    expect(initialOf("")).toBe("");
  });
});

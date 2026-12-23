import { describe, expect, it } from "vitest";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS, PROFILE_PRONOUNS_MAX_CHARS } from "@/lib/config";
import { initialOf, parseProfileDetails, profileDetailsSchema } from "./details";

const typed = { username: "mara", displayName: "Mara Okafor", about: "Slow films, long takes." };
// What comes out: the three extras are filled in when nothing was said about them.
const mara = { ...typed, link: "", pronouns: "", showCounts: true };

describe("profile details", () => {
  it("takes a username, a name and an about line", () => {
    expect(profileDetailsSchema.parse(typed)).toEqual(mara);
    expect(profileDetailsSchema.parse(mara)).toEqual(mara);
  });

  it("takes pronouns in the person's own words, on one line, up to the limit", () => {
    expect(profileDetailsSchema.parse({ ...typed, pronouns: " they /\n them " }).pronouns).toBe("they / them");
    expect(profileDetailsSchema.safeParse({ ...typed, pronouns: "a".repeat(PROFILE_PRONOUNS_MAX_CHARS) }).success).toBe(true);
    expect(profileDetailsSchema.safeParse({ ...typed, pronouns: "a".repeat(PROFILE_PRONOUNS_MAX_CHARS + 1) }).success).toBe(false);
  });

  it("takes an https link and refuses any other kind", () => {
    expect(profileDetailsSchema.parse({ ...typed, link: "https://mara.example/writing" }).link).toBe("https://mara.example/writing");
    expect(profileDetailsSchema.safeParse({ ...typed, link: "javascript:alert(1)" }).success).toBe(false);
  });

  it("shows the counts unless the person said not to", () => {
    expect(profileDetailsSchema.parse(typed).showCounts).toBe(true);
    expect(profileDetailsSchema.parse({ ...typed, showCounts: false }).showCounts).toBe(false);
    expect(profileDetailsSchema.safeParse({ ...typed, showCounts: "no" }).success).toBe(false);
  });

  it("takes an empty about line, but needs it to be there", () => {
    expect(profileDetailsSchema.parse({ ...mara, about: "" }).about).toBe("");
    expect(profileDetailsSchema.safeParse({ username: "mara", displayName: "Mara" }).success).toBe(false);
  });

  it("keeps the name and the about line on one line with no spare spaces", () => {
    const kept = profileDetailsSchema.parse({ username: " Mara ", displayName: "  Mara \n Okafor ", about: "Slow films,\n\nlong  takes. " });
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

  it("refuses a username that breaks the username rules", () => {
    expect(profileDetailsSchema.safeParse({ ...mara, username: "admin" }).success).toBe(false);
    expect(profileDetailsSchema.safeParse({ ...mara, username: "m k" }).success).toBe(false);
  });
});

describe("reading a kept profile back", () => {
  it("reads what was kept", () => {
    expect(parseProfileDetails(JSON.stringify(mara))).toEqual(mara);
    expect(parseProfileDetails(JSON.stringify(typed))).toEqual(mara);
  });

  it("reads a profile whose kept link fails the check as the same profile with no link", () => {
    const full = { ...mara, pronouns: "she/her", showCounts: false };
    for (const link of ["javascript:alert(1)", "http://mara.example", "https://192.168.0.1/", 7, null]) {
      expect(parseProfileDetails(JSON.stringify({ ...full, link })), String(link)).toEqual({ ...full, link: "" });
    }
  });

  it("still refuses a bad link when a profile is saved, so only kept text is forgiven", () => {
    expect(profileDetailsSchema.safeParse({ ...typed, link: "http://mara.example" }).success).toBe(false);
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

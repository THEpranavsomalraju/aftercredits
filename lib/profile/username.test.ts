import { describe, expect, it } from "vitest";
import { APP_NAME, USERNAME_MAX_CHARS, USERNAME_MIN_CHARS } from "@/lib/config";
import { isUsernameTaken, RESERVED_USERNAMES, USERNAME_REASONS, usernameProblem, usernameSchema } from "./username";

describe("the username rules", () => {
  it("takes lowercase letters, numbers and underscores", () => {
    for (const name of ["mara", "mara_k", "film_2046", "___", "007"]) {
      expect(usernameSchema.parse(name)).toBe(name);
      expect(usernameProblem(name)).toBeNull();
    }
  });

  it("tidies capitals and spaces at either end instead of refusing them", () => {
    expect(usernameSchema.parse("  Mara_K ")).toBe("mara_k");
  });

  it("takes a name at each end of the allowed length", () => {
    expect(usernameProblem("a".repeat(USERNAME_MIN_CHARS))).toBeNull();
    expect(usernameProblem("a".repeat(USERNAME_MAX_CHARS))).toBeNull();
  });

  it("refuses a name that is too short or too long, and says which", () => {
    expect(usernameProblem("a".repeat(USERNAME_MIN_CHARS - 1))).toBe(USERNAME_REASONS.short);
    expect(usernameProblem("a".repeat(USERNAME_MAX_CHARS + 1))).toBe(USERNAME_REASONS.long);
  });

  it("refuses nothing at all", () => {
    expect(usernameProblem("")).toBe(USERNAME_REASONS.empty);
    expect(usernameProblem("   ")).toBe(USERNAME_REASONS.empty);
  });

  it("refuses any other character", () => {
    for (const name of ["mara k", "mara-k", "mara.k", "mara@k", "márá", "мара", "mara/k", "<b>mara</b>", "ma\nra"]) {
      expect(usernameProblem(name), name).toBe(USERNAME_REASONS.letters);
    }
  });

  it("gives one reason at a time, the characters before the length", () => {
    const checked = usernameSchema.safeParse("a!");
    expect(checked.success).toBe(false);
    expect(checked.error?.issues).toHaveLength(1);
    expect(checked.error?.issues[0].message).toBe(USERNAME_REASONS.letters);
  });

  it("refuses something that is not text", () => {
    expect(usernameSchema.safeParse(undefined).success).toBe(false);
    expect(usernameSchema.safeParse(42).success).toBe(false);
  });
});

describe("reserved usernames", () => {
  it("refuses the site's own pages and words that sound like the site", () => {
    for (const name of ["admin", "films", "profile", "welcome", "join", "import", "support", APP_NAME.toLowerCase()]) {
      expect(usernameProblem(name), name).toBe(USERNAME_REASONS.reserved);
    }
  });

  it("refuses a reserved name however its capitals are typed", () => {
    expect(usernameProblem("Admin")).toBe(USERNAME_REASONS.reserved);
    expect(usernameProblem(" FILMS ")).toBe(USERNAME_REASONS.reserved);
  });

  it("takes a name that only contains a reserved one", () => {
    expect(usernameProblem("admin_mara")).toBeNull();
    expect(usernameProblem("filmsfilms")).toBeNull();
  });

  it("only lists names a person could otherwise take", () => {
    for (const name of RESERVED_USERNAMES) {
      expect(name, name).toMatch(/^[a-z0-9_]+$/);
      expect(name.length, name).toBeGreaterThanOrEqual(USERNAME_MIN_CHARS);
      expect(name.length, name).toBeLessThanOrEqual(USERNAME_MAX_CHARS);
    }
  });
});

describe("whether a username is taken", () => {
  it("always answers free until profiles are saved (#58)", async () => {
    expect(await isUsernameTaken("mara")).toBe(false);
  });
});

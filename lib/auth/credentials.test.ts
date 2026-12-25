import { describe, expect, it } from "vitest";
import { changePasswordSchema, credentialsSchema, forgotPasswordSchema, newPasswordSchema } from "@/lib/auth/credentials";
import { PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS } from "@/lib/config";

const good = { mode: "sign-up", email: "tess@example.com", password: "a".repeat(PASSWORD_MIN_CHARS) };

describe("credentialsSchema", () => {
  it("accepts a valid email and password", () => {
    expect(credentialsSchema.safeParse(good).success).toBe(true);
  });

  it("trims and lowercases the email", () => {
    const result = credentialsSchema.parse({ ...good, email: "  Tess@Example.com " });
    expect(result.email).toBe("tess@example.com");
  });

  it("refuses something that is not an email", () => {
    expect(credentialsSchema.safeParse({ ...good, email: "tess" }).success).toBe(false);
  });

  it("refuses a password one character too short", () => {
    const password = "a".repeat(PASSWORD_MIN_CHARS - 1);
    expect(credentialsSchema.safeParse({ ...good, password }).success).toBe(false);
  });

  it("refuses a very long password", () => {
    expect(credentialsSchema.safeParse({ ...good, password: "a".repeat(73) }).success).toBe(false);
  });

  it("refuses an unknown mode", () => {
    expect(credentialsSchema.safeParse({ ...good, mode: "delete" }).success).toBe(false);
  });

  it("refuses missing fields", () => {
    expect(credentialsSchema.safeParse({ mode: "sign-in" }).success).toBe(false);
  });
});

describe("a password, wherever one is chosen", () => {
  const choose = (password: unknown) => [
    credentialsSchema.safeParse({ ...good, password }),
    newPasswordSchema.safeParse({ password }),
    changePasswordSchema.safeParse({ current: "the old one", password }),
  ];

  it("is held to the same rules when creating an account, setting a new one and changing it, in the same words", () => {
    for (const password of ["a".repeat(PASSWORD_MIN_CHARS - 1), "a".repeat(PASSWORD_MAX_CHARS + 1), "", null, 12345678]) {
      const results = choose(password);
      expect(results.map((result) => result.success)).toEqual([false, false, false]);
      expect(new Set(results.map((result) => result.error?.issues[0].message)).size).toBe(1);
    }
    for (const password of ["a".repeat(PASSWORD_MIN_CHARS), "a".repeat(PASSWORD_MAX_CHARS)]) {
      expect(choose(password).map((result) => result.success)).toEqual([true, true, true]);
    }
  });

  it("says how short and how long, with the numbers from the config", () => {
    expect(newPasswordSchema.safeParse({ password: "short" }).error?.issues[0].message).toBe(`Use at least ${PASSWORD_MIN_CHARS} characters for your password.`);
    expect(newPasswordSchema.safeParse({ password: "a".repeat(PASSWORD_MAX_CHARS + 1) }).error?.issues[0].message).toBe(
      `Use ${PASSWORD_MAX_CHARS} characters or fewer for your password.`,
    );
  });

  it("holds the current password to no rules but being there, so an old short one can still be changed", () => {
    expect(changePasswordSchema.safeParse({ current: "old", password: "a".repeat(PASSWORD_MIN_CHARS) }).success).toBe(true);
    for (const current of ["", null, undefined]) {
      const result = changePasswordSchema.safeParse({ current, password: "a".repeat(PASSWORD_MIN_CHARS) });
      expect(result.error?.issues[0].message).toBe("Enter your current password.");
    }
  });
});

describe("forgotPasswordSchema", () => {
  it("tidies the email as sign-in does, and refuses what is not one", () => {
    expect(forgotPasswordSchema.parse({ email: "  Tess@Example.com " })).toEqual({ email: "tess@example.com" });
    for (const email of ["tess", "", null]) {
      expect(forgotPasswordSchema.safeParse({ email }).error?.issues[0].message).toBe("Enter a valid email address.");
    }
  });
});

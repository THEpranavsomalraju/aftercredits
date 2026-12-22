import { describe, expect, it } from "vitest";
import { credentialsSchema } from "@/lib/auth/credentials";
import { PASSWORD_MIN_CHARS } from "@/lib/config";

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

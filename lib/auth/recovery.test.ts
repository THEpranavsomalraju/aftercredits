import { describe, expect, it } from "vitest";
import { RECOVERY_SESSION_MINUTES } from "@/lib/config";
import { hasPassword, isRecovering } from "./recovery";

const NOW = Date.UTC(2026, 0, 1, 12);
const secondsAgo = (seconds: number) => NOW / 1000 - seconds;
const began = (method: string, seconds = 0) => ({ amr: [{ method, timestamp: secondsAgo(seconds) }] });

describe("isRecovering", () => {
  it("is true for a sign-in that began from a link in an email, however Supabase swapped the link", () => {
    expect(isRecovering(began("otp"), NOW)).toBe(true);
    expect(isRecovering(began("recovery"), NOW)).toBe(true);
  });

  it("is false for every ordinary sign-in, so a browser left signed in cannot set a password", () => {
    for (const method of ["password", "oauth", "email/signup", "token_refresh", "anonymous", "totp", "sso/saml", "magiclink", "invite"]) {
      expect(isRecovering(began(method), NOW), method).toBe(false);
    }
  });

  it("ends RECOVERY_SESSION_MINUTES after the link was opened, even though the session goes on", () => {
    const limit = RECOVERY_SESSION_MINUTES * 60;
    expect(isRecovering(began("otp", limit - 1), NOW)).toBe(true);
    expect(isRecovering(began("otp", limit + 1), NOW)).toBe(false);
    // A refreshed session keeps how it began, with the first time.
    expect(isRecovering({ amr: [{ method: "token_refresh", timestamp: secondsAgo(5) }, { method: "otp", timestamp: secondsAgo(limit + 60) }] }, NOW)).toBe(false);
  });

  it("does not believe a time that has not come yet", () => {
    expect(isRecovering(began("otp", -3600), NOW)).toBe(false);
  });

  it("is false when the claims do not say how the session began, or say it in another shape", () => {
    for (const claims of [null, undefined, {}, { amr: null }, { amr: "otp" }, { amr: ["otp", "recovery"] }, { amr: [null] }, { amr: [{ method: "otp" }] }, { amr: [{ method: "otp", timestamp: "now" }] }]) {
      expect(isRecovering(claims as never, NOW)).toBe(false);
    }
  });
});

describe("hasPassword", () => {
  it("is true for an account that signs in with an email and password, also one that has Google as well", () => {
    expect(hasPassword({ app_metadata: { providers: ["email"] } })).toBe(true);
    expect(hasPassword({ app_metadata: { providers: ["google", "email"] } })).toBe(true);
  });

  it("is false for an account made with Google alone, and when the claims do not say", () => {
    for (const claims of [{ app_metadata: { providers: ["google"] } }, { app_metadata: { providers: "email" } }, { app_metadata: {} }, {}, null, undefined]) {
      expect(hasPassword(claims)).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import { googleSiteProof } from "./site-proof";

// The code here is made up.
const CODE = "aB3dE6gH9jK2mN5pQ8sT1vW4yZ7_cF0hJ3lM6oR9u-X";

describe("the code that proves the site to Google", () => {
  it("is the code that was set, without the spaces around it", () => {
    expect(googleSiteProof({ GOOGLE_SITE_VERIFICATION: CODE })).toBe(CODE);
    expect(googleSiteProof({ GOOGLE_SITE_VERIFICATION: ` ${CODE}\n` })).toBe(CODE);
  });

  it("is left out when none is set", () => {
    expect(googleSiteProof({})).toBeUndefined();
    expect(googleSiteProof({ GOOGLE_SITE_VERIFICATION: "" })).toBeUndefined();
  });

  it("is left out when what was set is not a code, such as the whole tag pasted in", () => {
    expect(googleSiteProof({ GOOGLE_SITE_VERIFICATION: `<meta name="google-site-verification" content="${CODE}" />` })).toBeUndefined();
    expect(googleSiteProof({ GOOGLE_SITE_VERIFICATION: "short" })).toBeUndefined();
  });
});

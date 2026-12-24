import { z } from "zod";

// Google only names the site on its sign-in screen ("Sign in to Halation") once it has checked that the site's
// address is ours (#269). It checks by looking for a code of its own in the page's head. Search Console gives the
// code, and it goes in GOOGLE_SITE_VERIFICATION (see .env.example). It is not a secret: every visitor's browser
// is sent it.

/** What Search Console's codes are made of. Anything else is a mistake in the setting, and is left out of the page. */
const codeSchema = z.string().trim().regex(/^[A-Za-z0-9_-]{10,100}$/);

/** The code that proves to Google the site is ours, or undefined when none is set. */
export function googleSiteProof(settings: Record<string, string | undefined> = process.env): string | undefined {
  const code = codeSchema.safeParse(settings.GOOGLE_SITE_VERIFICATION);
  return code.success ? code.data : undefined;
}

import { z } from "zod";
import { PROFILE_LINK_MAX_CHARS } from "@/lib/config";

// The one link a profile can carry, to the person's writing. Plain functions only.
// The rule is strict on purpose, because the link is drawn on a page other people open:
// it must be a secure web address (https), with no sign-in part and a real host name.
// A host written with letters from another alphabet is kept the way the browser writes it,
// as "xn--" and plain letters, and shown that way, so a look-alike of a known site does not pass for it.

/** Why a link is refused, in words for the person. */
export const LINK_REASONS = {
  notHttps: "Use a link that starts with https://. Other kinds of link are not shown.",
  notAnAddress: "That is not a web address. Try one like https://example.com/writing.",
  signIn: "Leave out the name and password before the @.",
  numbers: "Use the site's name, not its number address.",
  tooLong: `Use a link of ${PROFILE_LINK_MAX_CHARS} characters or fewer.`,
} as const;

/** Kinds of link that are not web addresses and have no "//" after the colon. Each is refused as not https. */
const OTHER_SCHEMES = /^(javascript|data|vbscript|mailto|tel|sms|file|blob|about|view-source):/i;

/**
 * "example.com/writing" is taken as "https://example.com/writing", and so is "example.com:8443/writing":
 * a colon alone does not make a scheme, because a host can be followed by a port. Text names its own
 * scheme only when it has "://" after it, or is one of OTHER_SCHEMES.
 */
function withScheme(typed: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(typed) || OTHER_SCHEMES.test(typed) ? typed : `https://${typed}`;
}

type CheckedLink = { ok: true; link: string } | { ok: false; reason: string };

/**
 * Checks what was typed. Nothing typed is fine and gives "". Otherwise the link comes
 * back the way the browser itself writes it, or with the reason it is refused.
 */
export function checkLink(typed: string): CheckedLink {
  const trimmed = typed.trim();
  if (trimmed === "") return { ok: true, link: "" };
  if (trimmed.length > PROFILE_LINK_MAX_CHARS) return { ok: false, reason: LINK_REASONS.tooLong };
  // A space or a line break has no place in an address, and the browser would quietly drop some of them.
  if (/\s/.test(trimmed)) return { ok: false, reason: LINK_REASONS.notAnAddress };

  const address = withScheme(trimmed);
  if (!URL.canParse(address)) return { ok: false, reason: LINK_REASONS.notAnAddress };
  const url = new URL(address);

  if (url.protocol !== "https:") return { ok: false, reason: LINK_REASONS.notHttps };
  if (url.username !== "" || url.password !== "") return { ok: false, reason: LINK_REASONS.signIn };
  // An address made of numbers ("192.168.0.1", "[::1]") says nothing about where it leads.
  if (/^[\d.]+$/.test(url.hostname) || url.hostname.startsWith("[")) return { ok: false, reason: LINK_REASONS.numbers };
  // A real host has a dot in it, with a name on both sides: "example.com", never "localhost" or "example.com.".
  if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname)) return { ok: false, reason: LINK_REASONS.notAnAddress };
  if (url.href.length > PROFILE_LINK_MAX_CHARS) return { ok: false, reason: LINK_REASONS.tooLong };

  return { ok: true, link: url.href };
}

/** Why what was typed cannot be kept as the link, or null when it can. */
export function linkProblem(typed: string): string | null {
  const checked = checkLink(typed);
  return checked.ok ? null : checked.reason;
}

/** A profile's link as it is kept: "" for none, or a full https address. The server will reuse this (#58). */
export const profileLinkSchema = z.string().transform((typed, context) => {
  const checked = checkLink(typed);
  if (checked.ok) return checked.link;
  context.addIssue({ code: "custom", message: checked.reason });
  return z.NEVER;
});

/**
 * A kept link as it is shown: its host and path with no "https://" in front,
 * and no "/" left hanging at the end. "https://example.com/writing/" reads "example.com/writing".
 */
export function shownLink(link: string): string {
  return link.replace(/^https:\/\//, "").replace(/\/$/, "");
}

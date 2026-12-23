// The one link a person can put on their profile, such as the place they write. Plain functions only.

export const LINK_REASON = "Use a full web address that starts with https://, such as https://example.com.";

/**
 * Reads what was typed as an https address, or null when it is not one. "example.com" is
 * read as "https://example.com". Anything else that could open is refused: http, javascript:,
 * mail addresses, and addresses with a name or password in front of the site, which can
 * make one site look like another.
 */
export function readLink(typed: string): string | null {
  const text = typed.trim();
  if (text === "" || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "") return null;
    // A real site has a dot inside its name, which "localhost" and a single word do not.
    if (!/[^.]\.[^.]/.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The address as it is shown: "example.com/films", without https:// or a last slash. */
export function bareAddress(link: string): string {
  return link.replace(/^https:\/\//, "").replace(/\/$/, "");
}

// A film's country, as a page names it and as TMDB's lists are asked for it.
//
// Our database keeps the countries that made a film by the English names TMDB gives them ("South Korea",
// "Hong Kong SAR China"), which are the names the browser's own list of regions has (Intl.DisplayNames). So a
// name is turned into its two-letter code, and into the name a sentence uses, from that list and not from one
// typed here. A name that list does not have, as "Soviet Union", is shown as it is kept and has no code here.

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const fullNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
const shortNames = new Intl.DisplayNames(["en"], { type: "region", style: "short", fallback: "none" });

let codesByName: Map<string, string> | null = null;

/**
 * The two-letter code of a country from its English name: "South Korea" gives "KR". "" for a name that is no
 * country's today. A code that only stands for another ("SU" is read as Russia) is passed over, so a name is
 * never given the code of a country that is gone.
 */
export function countryCode(name: string): string {
  if (!codesByName) {
    codesByName = new Map();
    for (const first of LETTERS) {
      for (const second of LETTERS) {
        const code = first + second;
        if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
        const known = fullNames.of(code);
        if (known && !codesByName.has(known)) codesByName.set(known, code);
      }
    }
  }
  return codesByName.get(name) ?? "";
}

/**
 * A country's name as a heading or a sentence says it: the short name where there is one ("Hong Kong" for
 * "Hong Kong SAR China"), unless the short name is initials ("UK"), and otherwise the name as it is kept.
 */
export function countryShown(name: string): string {
  const code = countryCode(name);
  const short = code === "" ? undefined : shortNames.of(code);
  return short && short !== short.toUpperCase() ? short : name;
}

/** The few names that take "the" and do not show it by how they start or end. */
const PLURALS = new Set(["Netherlands", "Philippines", "Bahamas", "Maldives", "Gambia"]);

/** A country's name as it follows "from": "South Korea", "the United Kingdom", "the Czech Republic", "the Soviet Union". */
export function countryAfterFrom(shown: string): string {
  const takesThe = PLURALS.has(shown) || /^United /.test(shown) || / (Republic|Union|Islands|Emirates|Territories)$/.test(shown);
  return takesThe ? `the ${shown}` : shown;
}

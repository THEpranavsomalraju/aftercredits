import { MATCH_MIN_PERCENT } from "@/lib/config";

/**
 * What is known about the person reading, for putting reviews and people in order:
 * who they follow, and how close other people's taste is to theirs.
 */
export type Reader = {
  /** The usernames they follow. */
  following: string[];
  /** Match percent by username, as stored (docs/PROJECT.md, section 5). A person with no match is left out. */
  matches: Record<string, number>;
};

/** The reader's match with one person, or null when there is none that counts. */
export function matchOf(reader: Reader | null, name: string): number | null {
  const match = reader?.matches[name];
  return match !== undefined && match >= MATCH_MIN_PERCENT ? match : null;
}

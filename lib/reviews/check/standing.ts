import { sql } from "drizzle-orm";
import { logs, reviewAppeals, reviewChecks, reviewWatched } from "@/lib/db/schema";

// What the review check's answers come to for a log as it is now (#44), in SQL, so every query that sorts reviews
// into the two tabs or counts a rating asks the same thing.
//
// An answer is about the words it was given. Each row holds a hash of them, and counts only while that is the
// hash of the log's words now. So an edit resets everything here at once, with nothing to delete: the check's
// answers, a person's ruling on an appeal, and the writer's "I watched it".
//
// Nothing here says whether anyone may read the review. Put REVIEW_IS_PUBLIC (lib/logs/saved.ts) beside it.

/** SHA-256 of the review's words as the database holds them now, in hex: what hashOf gives for the same words. */
export const HASH_NOW = sql<string>`encode(sha256(convert_to(${logs.review}, 'UTF8')), 'hex')`;

/** True when a person read the writer's appeal about these words and moved them to Reviews. */
const MOVED_BY_A_PERSON = sql<boolean>`exists (
  select 1 from ${reviewAppeals}
  where ${reviewAppeals.logId} = ${logs.id} and ${reviewAppeals.status} = 'moved' and ${reviewAppeals.textHash} = ${HASH_NOW}
)`;

/**
 * WHICH TAB A PUBLIC REVIEW SITS IN. True for Thoughts: the words as they are now were checked, the three
 * answers were not all yes, and no person has moved them to Reviews since.
 *
 * Everything else sits in Reviews, and that includes every review with no answers: one never asked about, one
 * the check could not read ("not-checked"), one on a copy with no key, one edited since it was asked about.
 * A review is never out of sight because the check has not got to it.
 *
 * Which prompt or model gave the answers is not looked at. Answers about these very words stand until newer
 * ones replace them, so a new prompt does not empty Thoughts while the catch-up works through it.
 */
export const SITS_IN_THOUGHTS = sql<boolean>`(
  exists (
    select 1 from ${reviewChecks}
    where ${reviewChecks.logId} = ${logs.id} and ${reviewChecks.status} = 'checked' and not ${reviewChecks.passes}
      and ${reviewChecks.textHash} = ${HASH_NOW}
  )
  and not ${MOVED_BY_A_PERSON}
)`;

/**
 * True when the words as they are now say, by the check's reading and with their own words quoted, that the
 * writer did not watch the film or did not finish it, and the writer has not answered "I watched it" to these words.
 */
export const SAYS_NOT_WATCHED = sql<boolean>`(
  exists (
    select 1 from ${reviewChecks}
    where ${reviewChecks.logId} = ${logs.id} and ${reviewChecks.notWatched} and ${reviewChecks.textHash} = ${HASH_NOW}
  )
  and not exists (
    select 1 from ${reviewWatched}
    where ${reviewWatched.logId} = ${logs.id} and ${reviewWatched.textHash} = ${HASH_NOW}
  )
)`;

import { formatCount, formatFullDate } from "@/lib/format";
import type { MoveStep, Tally } from "./mover";

// What the card that moves a browser's logs says (components/logs-left-here.tsx). Every line is flat and exact,
// because it is about a person's data: see docs/VOICE.md. Nothing here names a film, a rating or a word of a
// review, at any step.

/** "1 log" or "312 logs". */
export const logCount = (count: number) => `${formatCount(count)}\u00a0${count === 1 ? "log" : "logs"}`;

/** The first question. It does not say the logs are the reader's: this browser may have been someone else's too. */
export function askWords(count: number, newest?: string): string {
  const watched = newest === undefined ? "" : ` The newest was watched on ${formatFullDate(newest)}.`;
  return `This browser holds ${logCount(count)} from before accounts kept them.${watched} If ${count === 1 ? "it’s" : "they’re"} yours, add ${count === 1 ? "it" : "them"} to your account.`;
}

export function movingWords(done: number, of: number | null): string {
  return of === null ? "Reading this browser’s logs." : `Adding ${formatCount(done)} of ${formatCount(of)} to your account.`;
}

/** It stopped part of the way. What was saved is said with its count, and so is what was not. */
export function stoppedWords(added: number | null, left: number): string {
  if (added === null) return "Your log didn’t load, so this stopped. Nothing in this browser was changed.";
  const saved = added === 0 ? "" : `${formatCount(added)} added to your account. `;
  return `${saved}${logCount(left)} didn’t save. ${left === 1 ? "It’s" : "They’re"} still in this browser.`;
}

export const UNREAD_WORDS = "This browser’s logs didn’t load. Try again.";

/**
 * What came of the move, a sentence for each heading that has any. Every log is counted under one heading, and a
 * log that may be added another day is never said to be one that can't be.
 */
export function movedWords({ added, alreadyThere, notNow, elsewhere, differ, cannot }: Tally): string {
  const lines: string[] = [];
  const stay = (count: number) => (count === 1 ? "stays" : "stay");
  if (added > 0) lines.push(`${formatCount(added)} added to your account.`);
  if (alreadyThere > 0) lines.push(`${formatCount(alreadyThere)} ${alreadyThere === 1 ? "was" : "were"} already there.`);
  if (notNow > 0) lines.push(`${formatCount(notNow)} couldn’t be added this time and ${stay(notNow)} in this browser.`);
  // Nothing is said about the other account, and nothing is known: only that the log is not free to add.
  if (elsewhere > 0) lines.push(`${formatCount(elsewhere)} ${elsewhere === 1 ? "is" : "are"} already in another account and ${stay(elsewhere)} in this browser.`);
  if (differ > 0) lines.push(`${formatCount(differ)} ${differ === 1 ? "differs" : "differ"} from what your account has for the same film and day, and ${stay(differ)} in this browser.`);
  if (cannot > 0) lines.push(`${formatCount(cannot)} can’t be added and ${stay(cannot)} in this browser.`);
  return lines.join(" ");
}

export const DELETE_QUESTION = "Delete the copy in this browser?";
export const NOT_DELETED = "The copy didn’t delete. Try again.";
/** One of the two places the browser kept logs gave them up and the other refused. */
export const PARTLY_DELETED = "Part of the copy didn’t delete. Try again.";

/** None of the logs is in the account. When every one is in another account already, that is all there is to say. */
export function noneMovedWords(tally: Tally): string {
  const { notNow, elsewhere, differ, cannot } = tally;
  if (elsewhere > 0 && notNow + differ + cannot === 0) {
    return elsewhere === 1 ? "This log is already in another account. It stays in this browser." : "These logs are already in another account. They stay in this browser.";
  }
  return movedWords(tally);
}

export function deletedWords(left: number): string {
  if (left === 0) return "The copy in this browser is deleted.";
  return `The copy in this browser is deleted, except ${formatCount(left)} that ${left === 1 ? "isn’t" : "aren’t"} in your account.`;
}

/** The words of a step that has only words. */
export function wordsOf(state: MoveStep): string {
  switch (state.step) {
    case "ask":
      return askWords(state.count, state.newest);
    case "moving":
      return movingWords(state.done, state.of);
    case "stopped":
      return stoppedWords(state.added, state.left);
    case "unread":
      return UNREAD_WORDS;
    case "moved":
      return movedWords(state);
    case "none-moved":
      return noneMovedWords(state);
    case "deleted":
      return deletedWords(state.left);
    case "wait":
    case "none":
      return "";
  }
}

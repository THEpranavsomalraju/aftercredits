import { APP_NAME, IMPORT_ASIDE_MAX, LIST_FILMS_MAX, LISTS_MAX, LOGS_MAX, LOGS_TOTAL_CHARS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { Refused, RefusedFor } from "@/lib/logs/account";
import type { ImportCounts, KeepSummary } from "./whole";

// The sentences that say what an import did. Plain functions, so the wording is tested.

/** The kinds of file the import reads, said before one is chosen on the import screen and the history page. */
export const FILES_TAKEN = `Choose your Letterboxd export, your IMDb ratings, a ${APP_NAME} download or any CSV with a column of titles.`;

/** Some browsers unzip a download on their own, and a file button cannot take a folder. Said beside FILES_TAKEN. */
export const UNZIPPED_HINT = "If your browser unzipped the export, drop the folder on this page.";

/** "1 film", "1,204 films". */
function count(n: number, one: string, many = `${one}s`): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** Joins parts the way a sentence does: "a", "a and b", "a, b and c". */
function list(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * The films and lists of an import, each film with the place it belongs to: "10 films from your log, 2 from Want to
 * watch and 1 list". `word` joins a film to its place: "from" for what leaves, "for" for what is about to arrive.
 * "films" is said once, by the first of the two that has any. "" when all are 0.
 */
function placedInWords({ films, want, lists }: { films: number; want: number; lists: number }, word: "from" | "for"): string {
  return list([
    ...(films > 0 ? [`${count(films, "film")} ${word} your log`] : []),
    ...(want > 0 ? [`${films > 0 ? formatCount(want) : count(want, "film")} ${word} Want to watch`] : []),
    ...(lists > 0 ? [count(lists, "list")] : []),
  ]);
}

/**
 * What a file has ready to keep, said before it is kept: "37 films for your log, 9 for Want to watch and 2 lists".
 * Films with nothing beside them need no place: "12 films". "" when all are 0.
 */
export function readyInWords(counts: { films: number; want: number; lists: number }): string {
  if (counts.want === 0 && counts.lists === 0) return counts.films > 0 ? count(counts.films, "film") : "";
  return placedInWords(counts, "for");
}

/**
 * What the Account screen asks before it undoes the last import, and what the button that does it says.
 * An import that only gave watch dates to logs that were there, or whose films are only left in a list the person
 * has added to, removes nothing that can be counted, so those are asked in words of their own.
 */
export function undoQuestion({ films, want, lists, putBack }: Pick<ImportCounts, "films" | "want" | "lists" | "putBack">): { question: string; button: string } {
  const added = placedInWords({ films, want, lists }, "from");
  if (added !== "") return { question: `Remove what your last import added: ${added}?`, button: "Remove them" };
  if (putBack > 0) return { question: `Take back the watch ${putBack === 1 ? "date" : "dates"} your last import gave ${count(putBack, "log")}?`, button: "Undo it" };
  return { question: "Undo your last import?", button: "Undo it" };
}

/**
 * What undoing an import did, from what the import had here just before: first what was removed and what was put
 * back, then each thing that was left and why. Never empty, so an undo always says what came of it.
 *
 * The last lines are for an import the account has no record of, undone in a browser that did not run it: one
 * made before the account kept records (#358). They are true of the code: recordFromAccount in lib/import/whole.ts
 * can only tell what carries the import's own moment. An import with a record in the account is undone whole
 * from any browser, and gets none of them.
 */
export function undoneInWords({ films, want, lists, putBack, stays, elsewhere }: Omit<ImportCounts, "importId">): string[] {
  const removed = placedInWords({ films, want, lists }, "from");
  const it = (n: number) => (n === 1 ? "it stays" : "they stay");
  return [
    ...(removed !== "" ? [`Removed ${removed}.`] : putBack > 0 ? [] : ["Nothing was removed."]),
    ...(putBack > 0 ? [`${count(putBack, "log")} the import gave a watch date ${putBack === 1 ? "is back as it was" : "are back as they were"}.`] : []),
    ...(stays.logs > 0 ? [`${count(stays.logs, "log")} changed since the import, so ${it(stays.logs)}.`] : []),
    ...(stays.filled > 0
      ? [`${count(stays.filled, "log")} the import gave a watch date changed since, so ${stays.filled === 1 ? "it’s" : "they’re"} left as ${stays.filled === 1 ? "it is" : "they are"}.`]
      : []),
    ...(stays.lists > 0 ? [`${count(stays.lists, "list")} ${stays.lists === 1 ? "has" : "have"} films you added, so ${it(stays.lists)} with those.`] : []),
    ...(elsewhere
      ? [
          "Only the browser that ran that import knows everything it added.",
          `Films and lists restored from a ${APP_NAME} download can’t be told from your own here, so they stay. Undo the import in that browser to remove them.`,
          "A watch date the import gave a log you already had stays too.",
        ]
      : []),
  ];
}

/** What keeping an export did: one line that leads, and the smaller things under it. */
export function summaryInWords(summary: KeepSummary): { headline: string; details: string[] } {
  const { films, want, lists, aside } = summary;
  const are = (n: number) => (n === 1 ? "is" : "are");
  const were = (n: number) => (n === 1 ? "was" : "were");
  const have = (n: number) => (n === 1 ? "has" : "have");

  const again = films.alreadyKept > 0;

  // What the import did, most important first. The first is the headline.
  const did = [
    // A file brought again adds to a log that is already there, so it counts new logs, not films.
    ...(films.logs > 0 && !again ? [`${count(films.added, "film")} ${are(films.added)} in your log.`] : []),
    ...(films.logs > 0 && again ? [`${count(films.logs, "new log")} ${are(films.logs)} in your log.`] : []),
    ...(films.logs === 0 && films.updated > 0 ? [`${count(films.updated, "log")} in your log ${have(films.updated)} a watch date now.`] : []),
    ...(want.added > 0 ? [`${count(want.added, "film")} ${are(want.added)} in Want to watch.`] : []),
    ...(lists.added > 0 ? [`${count(lists.added, "list")} ${are(lists.added)} with your lists.`] : []),
  ];
  const changed = did.length > 0;
  const headline = did[0] ?? "Everything in this file is here already. Nothing changed.";
  const details: string[] = [];

  if (films.logs > films.added && !again) {
    details.push(`That’s ${count(films.logs, "log")}: each rewatch has its own.`);
  }
  if (films.published > 0) details.push(`${count(films.published, "review")} ${are(films.published)} published.`);
  if (films.keptPrivate > 0) {
    details.push(
      `${count(films.keptPrivate, "review")} ${are(films.keptPrivate)} private. You can publish ${films.keptPrivate === 1 ? "it" : "them"} from your log.`,
    );
  }
  details.push(...did.slice(1));
  if (films.logs > 0 && films.updated > 0) {
    details.push(`${count(films.updated, "log")} that had no watch date ${have(films.updated)} one now.`);
  }
  if (changed && films.alreadyKept > 0) {
    details.push(`${count(films.alreadyKept, "log")} ${were(films.alreadyKept)} in your log already and ${films.alreadyKept === 1 ? "hasn’t" : "haven’t"} changed.`);
  }
  if (want.alreadyLogged > 0) {
    details.push(
      `${count(want.alreadyLogged, "film")} for Want to watch ${want.alreadyLogged === 1 ? "is" : "are"} already in your log and ${were(want.alreadyLogged)} left out.`,
    );
  }
  if (changed && want.alreadySaved > 0) details.push(`${count(want.alreadySaved, "film")} ${were(want.alreadySaved)} in Want to watch already.`);
  if (changed && lists.alreadyHere > 0) {
    details.push(`${count(lists.alreadyHere, "list")} ${were(lists.alreadyHere)} here already and ${were(lists.alreadyHere)} left as ${lists.alreadyHere === 1 ? "it is" : "they are"}.`);
  }

  // What did not come over, each said plainly.
  const leftOut: string[] = [];
  if (films.ratingsLeftOut > 0) {
    leftOut.push(
      `${count(films.ratingsLeftOut, "film")} ${have(films.ratingsLeftOut)} two ratings in the file. The one from the latest dated viewing was kept.`,
    );
  }
  if (films.skipped > 0) leftOut.push(`${count(films.skipped, "film")} you skipped ${were(films.skipped)} left out.`);
  if (films.noRoom > 0) leftOut.push(`${count(films.noRoom, "log")} didn’t fit. Your log holds ${formatCount(LOGS_MAX)}.`);
  if (want.noRoom > 0) leftOut.push(`${count(want.noRoom, "film")} didn’t fit in Want to watch, which holds ${formatCount(SAVED_FILMS_MAX)}.`);
  if (lists.noRoom > 0) leftOut.push(`${count(lists.noRoom, "list")} didn’t fit. You can have ${formatCount(LISTS_MAX)} lists.`);
  if (lists.filmsNoRoom > 0) leftOut.push(`${count(lists.filmsNoRoom, "film")} didn’t fit in ${lists.added === 1 ? "the list" : "their lists"}. A list holds ${formatCount(LIST_FILMS_MAX)} films.`);
  if (aside.added > 0) {
    leftOut.push(`${count(aside.added, "film")} ${aside.added === 1 ? "wasn’t" : "weren’t"} found. ${aside.added === 1 ? "It’s" : "They’re"} set aside to find later.`);
  }
  if (aside.noRoom > 0) leftOut.push(`${count(aside.noRoom, "more film")} ${aside.noRoom === 1 ? "wasn’t" : "weren’t"} found and didn’t fit with the ones set aside, which hold ${formatCount(IMPORT_ASIDE_MAX)}.`);

  return { headline, details: [...details, ...leftOut] };
}

/**
 * The line that closes the result when nothing was left out. `warnings` are what the reader of
 * the file skipped. It only speaks of what was read: a file can hold things the import does not read at all.
 */
export function nothingLeftOut(summary: KeepSummary, warnings: number): string {
  const { films, want, lists, aside } = summary;
  const left = films.ratingsLeftOut + films.skipped + films.noRoom + want.noRoom + lists.noRoom + lists.filmsNoRoom + aside.added + aside.noRoom + warnings;
  return left === 0 && films.logs > 0 ? "Every rating, watch date, rewatch, tag and review read from the file is on its log." : "";
}

/** "3 films still to find". */
export function stillToFind(n: number): string {
  return `${count(n, "film")} still to find`;
}

// What an import says while its logs are saved to the person's account, and when the account did not take them all.
// Each line is true of lib/logs/account.ts and lib/logs/store.ts: nothing is called saved before the server said so.

/** How far saving, or undoing, has got: "350 of 1,000 logs". */
export function progressInWords(done: number, total: number): string {
  return `${formatCount(done)} of ${count(total, "log")}`;
}

/** The line that leads when the account did not take every log: "788 of 1,000 logs are in your account." */
export function savedSoFar(saved: number, total: number): string {
  return `${formatCount(saved)} of ${count(total, "log")} ${total === 1 ? "is" : "are"} in your account.`;
}

/** The logs that may be saved on another try. It stands beside the "Try again" button, so it does not repeat it. */
export function notSavedYet(left: number): string {
  return `${count(left, "log")} ${left === 1 ? "isn’t" : "aren’t"} saved yet.`;
}

/** Each reason in the order it is said. */
const REFUSED_ORDER: RefusedFor[] = ["film-not-found", "full", "too-much-text", "other"];

/**
 * The logs the account refused for good, one line for each reason, with how many. Trying again cannot save
 * these, so no line here suggests it.
 * - "film-not-found": the film is not one this site can add: TMDB does not have it, or has it without a release date.
 * - "full": LOGS_MAX. "too-much-text": LOGS_TOTAL_CHARS_MAX.
 * - "other": the account's rules refuse the log as it is in the file, or the request was refused.
 */
export function refusedInWords(refused: Refused): string[] {
  return REFUSED_ORDER.flatMap((reason) => {
    const n = refused[reason] ?? 0;
    if (n === 0) return [];
    const notSaved = `${count(n, "log")} ${n === 1 ? "wasn’t" : "weren’t"} saved.`;
    if (reason === "film-not-found") return [`${notSaved} ${n === 1 ? "Its film" : "Their films"} can’t be added here.`];
    if (reason === "full") return [`${notSaved} Your log is full at ${formatCount(LOGS_MAX)}.`];
    if (reason === "too-much-text") return [`${notSaved} Your reviews are at their limit of ${formatCount(LOGS_TOTAL_CHARS_MAX)} characters.`];
    return [`${notSaved} Trying again won’t add ${n === 1 ? "it" : "them"}.`];
  });
}

/**
 * Said with an import's result where the log is kept in the account, because some of what an import adds may
 * not be: the films set aside are kept in this browser (lib/import/store.ts), and so are Want to watch and the
 * lists unless `wantInAccount` and `listsInAccount` say the account keeps them (lib/saved/store.ts,
 * lib/lists/store.ts). "" when the import added none of what the browser keeps.
 */
export function keptInBrowser(summary: KeepSummary, wantInAccount = false, listsInAccount = false): string {
  const parts = [
    ...(summary.want.added > 0 && !wantInAccount ? ["Want to watch"] : []),
    ...(summary.lists.added > 0 && !listsInAccount ? ["your lists"] : []),
    ...(summary.aside.added > 0 ? ["the films set aside"] : []),
  ];
  if (parts.length === 0) return "";
  const said = list(parts);
  const alone = parts.length === 1 && parts[0] === "Want to watch";
  return `${said.charAt(0).toUpperCase()}${said.slice(1)} ${alone ? "is" : "are"} kept in this browser.`;
}

/** The account did not take every film an import had for Want to watch. Importing the file again adds only the ones that are missing. */
export const WANT_NOT_SAVED = "Some films for Want to watch didn’t save. Import the file again.";

/** The account did not take the whole undo. What is left of the import is on screen again, and Undo is still there. */
export const UNDO_NOT_FINISHED = "The undo didn’t finish. Some of what that import added is still in your account. Try again.";

/** The person's log could not be read, so the undo did not start: nothing is known about what the import left there. */
export const UNDO_NOT_STARTED = "Your log didn’t load, so nothing was undone. Try again.";

const MS_IN_A_MINUTE = 60_000;

/**
 * The server asked for a pause before more logs are sent, longer than an import waits by itself
 * (LOG_BATCH_WAIT_MAX_MS). `waitMs` is how long it said, or null when it did not say. It stands beside "Try again".
 */
export function askedToWait(waitMs: number | null): string {
  if (waitMs === null) return "The site asked for a pause. Try again in a few minutes.";
  const minutes = Math.ceil(waitMs / MS_IN_A_MINUTE);
  return `The site asked for a pause. Try again in ${minutes <= 1 ? "a minute" : `${formatCount(minutes)} minutes`}.`;
}

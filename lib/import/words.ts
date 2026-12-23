import { APP_NAME, IMPORT_ASIDE_MAX, LIST_FILMS_MAX, LISTS_MAX, LOGS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { KeepSummary } from "./whole";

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

/** What an export holds or an import added: "37 films, 9 films for Want to watch and 2 lists". "" when all are 0. */
export function countsInWords({ films, want, lists }: { films: number; want: number; lists: number }): string {
  return list([
    ...(films > 0 ? [count(films, "film")] : []),
    ...(want > 0 ? [`${count(want, "film")} for Want to watch`] : []),
    ...(lists > 0 ? [count(lists, "list")] : []),
  ]);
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
  if (films.notes > 0) {
    details.push(
      `${count(films.notes, "shorter piece")} of writing ${are(films.notes)} kept as ${films.notes === 1 ? "a private note" : "private notes"}.`,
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

/** What a file's reviews are, before anything is kept: how many can be published, and how many are too short. */
export function reviewsInWords(publishable: number, short: number): string {
  const long =
    publishable === 0
      ? ""
      : `${count(publishable, "review")} ${publishable === 1 ? "is" : "are"} long enough to publish.`;
  const shorter =
    short === 0
      ? ""
      : `${count(short, "shorter one")} ${short === 1 ? "stays a private note" : "stay private notes"} either way.`;
  return [long, shorter].filter(Boolean).join(" ");
}

/** "3 films still to find". */
export function stillToFind(n: number): string {
  return `${count(n, "film")} still to find`;
}

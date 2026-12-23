import { IMPORT_ASIDE_MAX, LIST_FILMS_MAX, LISTS_MAX, LOGS_MAX, REVIEW_MIN_CHARS, SAVED_FILMS_MAX } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { KeepSummary } from "./whole";

// The sentences that say what an import did. Plain functions, so the wording is tested.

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
    details.push(`That is ${count(films.logs, "log")}: a film you watched more than once has a log for each time.`);
  }
  if (films.published > 0) details.push(`${count(films.published, "review")} ${are(films.published)} published.`);
  if (films.keptPrivate > 0) {
    details.push(
      `${count(films.keptPrivate, "review")} ${are(films.keptPrivate)} private. You can publish ${films.keptPrivate === 1 ? "it" : "them"} from your log whenever you like.`,
    );
  }
  if (films.notes > 0) {
    details.push(
      `${count(films.notes, "shorter piece")} of writing ${are(films.notes)} kept as ${films.notes === 1 ? "a private note on its log" : "private notes on their logs"}.`,
    );
  }
  details.push(...did.slice(1));
  if (films.logs > 0 && films.updated > 0) {
    details.push(`${count(films.updated, "log")} that had no watch date ${have(films.updated)} one now, from this file.`);
  }
  if (changed && films.alreadyKept > 0) {
    details.push(`${count(films.alreadyKept, "log")} ${were(films.alreadyKept)} in your log already and ${have(films.alreadyKept)} not changed.`);
  }
  if (want.alreadyLogged > 0) {
    details.push(
      `${count(want.alreadyLogged, "film")} you saved for later ${want.alreadyLogged === 1 ? "is one" : "are ones"} you have logged, so ${want.alreadyLogged === 1 ? "it was" : "they were"} left out of Want to watch.`,
    );
  }
  if (changed && want.alreadySaved > 0) details.push(`${count(want.alreadySaved, "film")} ${were(want.alreadySaved)} in Want to watch already.`);
  if (changed && lists.alreadyHere > 0) {
    details.push(`${count(lists.alreadyHere, "list")} ${were(lists.alreadyHere)} here already, so ${lists.alreadyHere === 1 ? "it was" : "they were"} left as ${lists.alreadyHere === 1 ? "it is" : "they are"}.`);
  }

  // What did not come over, each said plainly.
  const leftOut: string[] = [];
  if (films.ratingsLeftOut > 0) {
    leftOut.push(
      `${count(films.ratingsLeftOut, "film")} ${have(films.ratingsLeftOut)} one rating in the file\u2019s list of ratings and another on ${films.ratingsLeftOut === 1 ? "its" : "their"} latest dated viewing. The viewing\u2019s rating was kept and the other was left out.`,
    );
  }
  if (films.skipped > 0) leftOut.push(`${count(films.skipped, "film")} you skipped ${were(films.skipped)} left out.`);
  if (films.noRoom > 0) leftOut.push(`${count(films.noRoom, "log")} did not fit. Your log holds up to ${formatCount(LOGS_MAX)} for now.`);
  if (want.noRoom > 0) leftOut.push(`${count(want.noRoom, "film")} did not fit in Want to watch, which holds up to ${formatCount(SAVED_FILMS_MAX)}.`);
  if (lists.noRoom > 0) leftOut.push(`${count(lists.noRoom, "list")} did not fit. You can have up to ${formatCount(LISTS_MAX)} lists.`);
  if (lists.filmsNoRoom > 0) leftOut.push(`${count(lists.filmsNoRoom, "film")} did not fit in ${lists.added === 1 ? "the list" : "their lists"}. A list holds up to ${formatCount(LIST_FILMS_MAX)} films.`);
  if (aside.added > 0) {
    leftOut.push(`${count(aside.added, "film")} could not be found yet. ${aside.added === 1 ? "It is" : "They are"} set aside, and you can find ${aside.added === 1 ? "it" : "them"} whenever you like.`);
  }
  if (aside.noRoom > 0) leftOut.push(`${count(aside.noRoom, "more film")} could not be found and did not fit in the ones set aside, which holds up to ${formatCount(IMPORT_ASIDE_MAX)}.`);

  return { headline, details: [...details, ...leftOut] };
}

/**
 * The line that closes the result when nothing was left out. `warnings` are what the reader of
 * the file skipped. It only speaks of what we read: a file can hold things we do not read at all.
 */
export function nothingLeftOut(summary: KeepSummary, warnings: number): string {
  const { films, want, lists, aside } = summary;
  const left = films.ratingsLeftOut + films.skipped + films.noRoom + want.noRoom + lists.noRoom + lists.filmsNoRoom + aside.added + aside.noRoom + warnings;
  return left === 0 && films.logs > 0 ? "Every rating, watch date, rewatch, tag and review we read in the file is on its log." : "";
}

/** What a file's reviews are, before anything is kept: how many can be published, and how many are too short. */
export function reviewsInWords(publishable: number, short: number): string {
  const long =
    publishable === 0
      ? ""
      : `${count(publishable, "review")} in this file ${publishable === 1 ? "is" : "are"} long enough to publish, which takes ${formatCount(REVIEW_MIN_CHARS)} characters.`;
  const shorter =
    short === 0
      ? ""
      : `${count(short, "shorter one")} ${short === 1 ? "stays a private note on its log" : "stay private notes on their logs"} either way.`;
  return [long, shorter].filter(Boolean).join(" ");
}

/** "3 films still to find". */
export function stillToFind(n: number): string {
  return `${count(n, "film")} still to find`;
}

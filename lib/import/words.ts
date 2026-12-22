import { IMPORT_ASIDE_MAX, IMPORT_KEPT_FILMS_MAX, LIST_FILMS_MAX, LISTS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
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
  const did = [
    ...(films.added > 0 ? [`${count(films.added, "new film")}`] : []),
    ...(films.updated > 0 ? [`${formatCount(films.updated)} updated`] : []),
    ...(want.added > 0 ? [`${formatCount(want.added)} added to Want to watch`] : []),
    ...(lists.added > 0 ? [count(lists.added, "list")] : []),
  ];
  const headline = did.length === 0 ? "Everything in this export is here already. Nothing changed." : `${did.join(", ")}.`;

  const were = (n: number) => (n === 1 ? "was" : "were");
  const details: string[] = [];
  if (did.length > 0 && films.alreadyKept > 0) {
    details.push(`${count(films.alreadyKept, "film")} ${were(films.alreadyKept)} here already and ${films.alreadyKept === 1 ? "has" : "have"} not changed.`);
  }
  if (films.updated > 0) details.push("An updated film takes its rating, review and watch date from this export.");
  if (want.alreadyLogged > 0) {
    details.push(
      `${count(want.alreadyLogged, "film")} you saved for later ${want.alreadyLogged === 1 ? "is one" : "are ones"} you have logged, so ${want.alreadyLogged === 1 ? "it was" : "they were"} left out of Want to watch.`,
    );
  }
  if (did.length > 0 && want.alreadySaved > 0) details.push(`${count(want.alreadySaved, "film")} ${were(want.alreadySaved)} in Want to watch already.`);
  if (did.length > 0 && lists.alreadyHere > 0) {
    details.push(`${count(lists.alreadyHere, "list")} ${were(lists.alreadyHere)} brought over before, so ${lists.alreadyHere === 1 ? "it was" : "they were"} left as ${lists.alreadyHere === 1 ? "it is" : "they are"}.`);
  }
  if (films.noRoom > 0) details.push(`${count(films.noRoom, "film")} did not fit. Up to ${formatCount(IMPORT_KEPT_FILMS_MAX)} imported films can be kept for now.`);
  if (want.noRoom > 0) details.push(`${count(want.noRoom, "film")} did not fit in Want to watch, which holds up to ${formatCount(SAVED_FILMS_MAX)}.`);
  if (lists.noRoom > 0) details.push(`${count(lists.noRoom, "list")} did not fit. You can have up to ${formatCount(LISTS_MAX)} lists.`);
  if (lists.filmsNoRoom > 0) details.push(`${count(lists.filmsNoRoom, "film")} did not fit in ${lists.added === 1 ? "the list" : "their lists"}. A list holds up to ${formatCount(LIST_FILMS_MAX)} films.`);
  if (aside.added > 0) {
    details.push(`${count(aside.added, "film")} could not be found yet. ${aside.added === 1 ? "It is" : "They are"} set aside, and you can find ${aside.added === 1 ? "it" : "them"} whenever you like.`);
  }
  if (aside.noRoom > 0) details.push(`${count(aside.noRoom, "more film")} could not be found and did not fit in the ones set aside, which holds up to ${formatCount(IMPORT_ASIDE_MAX)}.`);
  return { headline, details };
}

/** "3 films still to find". */
export function stillToFind(n: number): string {
  return `${count(n, "film")} still to find`;
}

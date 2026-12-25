import {
  IMPORT_ASIDE_ENTRIES_MAX,
  IMPORT_ASIDE_MAX,
  IMPORT_TITLE_MAX_CHARS,
  IMPORT_UNDO_MAX,
  LIST_NOTE_MAX_CHARS,
  SAVED_TITLE_MAX_CHARS,
} from "@/lib/config";
import { filmKey, type ImportedList, type NamedFilm } from "@/lib/letterboxd/extras";
import {
  createList,
  deleteList,
  findList,
  hasEveryList,
  hasFilm,
  isListFull as isFilmListFull,
  tidyName,
  type FilmList,
  type ListEntry,
} from "@/lib/lists/model";
import { addSaved, hasSaved, idWithoutPage, isListFull, type FilmToSave, type SavedFilm } from "@/lib/saved/model";
import { filmsToMatch, type WholeExport } from "./files";
import type { MatchedFilm } from "./match";
import { addLogs, filledByImport, filmsFromImport, undoLogs, type MyLog } from "@/lib/logs/mine";
import { canPublish } from "@/lib/reviews";
import { diaryByFilm, entriesOf, logsToKeep, toLogs, withChoice, type ReviewChoice } from "./model";
import { restoredStillHere, takeBackRestored } from "./sources/restore";
import type { SourceFilm } from "./sources/types";
import { entriesOfAside, type AsideFilm, type ImportRecord, type ImportTrail } from "./trail";

// Keeping a whole export, and taking it back. An export touches four things: the person's
// log, Want to watch, their lists, and the import's own trail. Every function
// here takes all four as they are and hands back all four as they should be. Nothing
// reads the clock or makes an id: `now`, the import's id and new list ids are passed in.

/** Everything an import can change. */
export type Everything = {
  /** The person's whole log, whatever made each log in it. */
  logs: MyLog[];
  saved: SavedFilm[];
  lists: FilmList[];
  trail: ImportTrail;
};

/** What the person decided on the import screen. */
export type Choice = {
  whole: Omit<WholeExport, "films"> & { films: SourceFilm[] };
  /** One entry per film in filmsToMatch(whole), in that order: the TMDB film, or null for one that was not found. */
  chosen: (MatchedFilm | null)[];
  /** The places in that same order of films the person said to leave out for good. */
  skipped: ReadonlySet<number>;
  /** What to do with the reviews in the file. Left out, they are kept private. Our own download ignores it. */
  reviews?: ReviewChoice;
};

/** What keeping an export did, in numbers. */
export type KeepSummary = {
  films: {
    /** How many different films the logs this added are of. */
    added: number;
    /** How many logs this added. More than `added` when a film was watched more than once. */
    logs: number;
    /** Of the logs added, how many have a review that is published, and how many have one kept private. */
    published: number;
    keptPrivate: number;
    /** Logs that had no watch date and have one now. */
    updated: number;
    /** Logs that were here already, and so were left as they are. */
    alreadyKept: number;
    /** Logs that did not fit. */
    noRoom: number;
    /** Films whose own rating differs from the rating on their newest viewing, and so was left out. */
    ratingsLeftOut: number;
    /** Films the person said to leave out. */
    skipped: number;
  };
  want: {
    added: number;
    alreadySaved: number;
    /** Left out of Want to watch because the person has logged the film. */
    alreadyLogged: number;
    noRoom: number;
  };
  lists: {
    added: number;
    /** Brought in by an earlier import, and still there. */
    alreadyHere: number;
    /** Lists that did not fit, because the person has every list they may. */
    noRoom: number;
    /** Films that did not fit in a list that was brought over. */
    filmsNoRoom: number;
  };
  aside: {
    /** Films that were not found and are now set aside to find later. */
    added: number;
    noRoom: number;
  };
};

/** A film TMDB knows, as Want to watch and the lists keep it. We look for no page of our own for it. */
export function toSavedFilm(film: MatchedFilm): FilmToSave {
  return {
    filmId: idWithoutPage(film.tmdbId),
    title: film.title.slice(0, SAVED_TITLE_MAX_CHARS),
    inCatalogue: false,
    tmdbId: film.tmdbId,
    ...(film.year !== undefined && { year: film.year }),
    ...(film.poster && { poster: film.poster }),
  };
}

/** What tells an exported list apart from every other: its own address, or its name when it has none. */
function sourceOf(list: ImportedList): string {
  return (list.url || `name:${tidyName(list.name).toLowerCase()}`).slice(0, 400);
}

const tidyNote = (note: string) => note.trim().slice(0, LIST_NOTE_MAX_CHARS).trim();

/** The name for a brought-over list whose file does not name it. */
export const UNNAMED_LIST = "List from Letterboxd";

/**
 * Keeps a whole export.
 *
 * - Every viewing of its logged films becomes a log in the person's log (see logsToKeep and addLogs).
 * - A film saved for later goes into Want to watch, unless it is there already or is a
 *   film the person has logged, here or in this export.
 * - Each list becomes one of the person's lists, with its films in order and their notes,
 *   unless an earlier import brought the same list and it is still there.
 * - A film that was not found, and not skipped, is set aside with where it belongs.
 *
 * Every limit of the three stores holds, and what did not fit is counted. Bringing the
 * same export twice changes nothing.
 */
export function keepWhole(
  before: Everything,
  { whole, chosen, skipped, reviews = "private" }: Choice,
  importId: string,
  now: string,
  newListId: () => string,
): { after: Everything; summary: KeepSummary } {
  const all = filmsToMatch(whole);
  const placeOf = new Map(all.map((film, index) => [filmKey(film), index]));
  const place = (film: NamedFilm) => placeOf.get(filmKey(film)) ?? -1;

  // Films set aside by this import, by id. One film can be logged, wanted and in lists at once.
  const aside = new Map<string, AsideFilm>();
  const setAside = (film: NamedFilm): AsideFilm => {
    const id = filmKey(film).slice(0, IMPORT_TITLE_MAX_CHARS + 8);
    let one = aside.get(id);
    if (!one) {
      one = { id, importId, title: film.title.slice(0, IMPORT_TITLE_MAX_CHARS), year: film.year, logged: false, wanted: false, lists: [] };
      aside.set(id, one);
    }
    return one;
  };

  // The logged films.
  const toKeep = logsToKeep(whole, chosen, reviews);
  const films = addLogs(before.logs, toKeep.logs, importId, now, newListId);
  const diary = diaryByFilm(whole.diary);
  whole.films.forEach((film, index) => {
    if (chosen[index] || skipped.has(index)) return;
    const { entries } = entriesOf(film, diary.get(filmKey(film)));
    Object.assign(setAside(film), {
      logged: true,
      entries: withChoice(entries, reviews, film.entries !== undefined).slice(0, IMPORT_ASIDE_ENTRIES_MAX),
    });
  });

  // The films saved for later.
  const logged = new Set(films.logs.map((log) => log.film.tmdbId));
  const want = { added: 0, alreadySaved: 0, alreadyLogged: 0, noRoom: 0 };
  const savedFilmIds: string[] = [];
  const wantedSeen = new Set<number>();
  let saved = before.saved;
  for (const film of whole.wanted) {
    const at = place(film);
    const match = chosen[at];
    if (!match) {
      if (!skipped.has(at)) setAside(film).wanted = true;
      continue;
    }
    // Two rows of the file can turn out to be one TMDB film.
    if (wantedSeen.has(match.tmdbId)) continue;
    wantedSeen.add(match.tmdbId);

    const toSave = toSavedFilm(match);
    if (logged.has(match.tmdbId)) want.alreadyLogged++;
    else if (hasSaved(saved, toSave)) want.alreadySaved++;
    else if (isListFull(saved)) want.noRoom++;
    else {
      saved = addSaved(saved, toSave, now);
      savedFilmIds.push(toSave.filmId);
      want.added++;
    }
  }

  // The lists.
  const listCounts = { added: 0, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 };
  const madeLists: ImportRecord["lists"] = [];
  let lists = before.lists;
  for (const list of whole.lists) {
    const source = sourceOf(list);
    const broughtBefore = [...before.trail.imports.flatMap((record) => record.lists), ...madeLists].some(
      (made) => made.source === source && findList(lists, made.listId),
    );
    if (broughtBefore) {
      listCounts.alreadyHere++;
      continue;
    }
    if (hasEveryList(lists)) {
      listCounts.noRoom++;
      continue;
    }

    const listId = newListId();
    const withList = createList(lists, { id: listId, name: tidyName(list.name) || UNNAMED_LIST, description: list.description }, now);
    const made = findList(withList, listId);
    if (!made) {
      listCounts.noRoom++;
      continue;
    }

    const entries: ListEntry[] = [];
    let waiting = 0;
    list.films.forEach((film, position) => {
      const at = place(film);
      const match = chosen[at];
      if (!match) {
        if (skipped.has(at)) return;
        const one = setAside(film);
        if (!one.lists.some((belongs) => belongs.listId === listId)) one.lists.push({ listId, position, note: tidyNote(film.note) });
        waiting++;
        return;
      }
      const toSave = toSavedFilm(match);
      if (entries.some((entry) => entry.film.tmdbId === match.tmdbId)) return;
      if (isFilmListFull({ ...made, entries })) listCounts.filmsNoRoom++;
      else entries.push({ film: toSave, note: tidyNote(film.note), addedAt: now });
    });
    // A list with nothing found and nothing still to find would be an empty box, so it is not made.
    if (entries.length === 0 && waiting === 0) continue;

    lists = withList.map((one) => (one.id === listId ? { ...made, entries } : one));
    madeLists.push({ listId, source, filmIds: entries.map((entry) => entry.film.filmId) });
    listCounts.added++;
  }

  // The films set aside. One that is waiting already, from an earlier import, stays as it is.
  const waitingAlready = new Set(before.trail.aside.map((film) => film.id));
  const fresh = [...aside.values()]
    // A list that was not made in the end has no one waiting for it.
    .map((film) => ({ ...film, lists: film.lists.filter((belongs) => madeLists.some((made) => made.listId === belongs.listId)) }))
    .filter((film) => (film.logged || film.wanted || film.lists.length > 0) && !waitingAlready.has(film.id));
  const room = Math.max(IMPORT_ASIDE_MAX - before.trail.aside.length, 0);
  const setAsideNow = fresh.slice(0, room);

  const record: ImportRecord = { importId, at: now, savedFilmIds, lists: madeLists, before: films.before, filled: films.filled };
  const didSomething =
    films.logs !== before.logs || savedFilmIds.length > 0 || madeLists.length > 0 || setAsideNow.length > 0;
  const trail: ImportTrail = didSomething
    ? { aside: [...before.trail.aside, ...setAsideNow], imports: [...before.trail.imports, record].slice(-IMPORT_UNDO_MAX) }
    : before.trail;

  return {
    after: { logs: films.logs, saved, lists, trail },
    summary: {
      films: {
        added: new Set(films.added.map((log) => log.film.tmdbId)).size,
        logs: films.added.length,
        ...countWriting(films.added),
        updated: films.before.length,
        alreadyKept: films.alreadyHere,
        noRoom: films.noRoom,
        ratingsLeftOut: toKeep.ratingsLeftOut,
        skipped: [...skipped].filter((index) => index < whole.films.length).length,
      },
      want,
      lists: listCounts,
      aside: { added: setAsideNow.length, noRoom: fresh.length - setAsideNow.length },
    },
  };
}

/** How the reviews on some logs are kept: published, or private. */
function countWriting(logs: MyLog[]): { published: number; keptPrivate: number } {
  const counts = { published: 0, keptPrivate: 0 };
  for (const log of logs) {
    if (!canPublish(log.text)) continue;
    if (log.unpublished || log.onlyMe) counts.keptPrivate++;
    else counts.published++;
  }
  return counts;
}

/**
 * What an import did, worked out from the account alone, for a browser that did not run it and so has no note
 * of it, when the account has no record of the import either: one made before it kept them (see recordOf).
 * Null when no log here names the import.
 *
 * Everything an import adds carries the import's own moment, to the millisecond: its logs, the films it put in
 * Want to watch, the lists it made and the films in them. So when all the import's logs share one moment, a
 * saved film or a list with that same moment is the import's. Nothing a person does by hand has it.
 *
 * This cannot see what our own download put back, which keeps the moments the download gave it, or which logs
 * the import filled in. The record says so (`elsewhere`), and undo leaves those where they are.
 */
export function recordFromAccount({ logs, saved, lists }: Pick<Everything, "logs" | "saved" | "lists">, importId: string): ImportRecord | null {
  const moments = [...new Set(logs.filter((log) => log.importId === importId).map((log) => log.loggedAt))];
  if (moments.length === 0) return null;
  const at = moments[0];
  // Logs from our own download keep the moments they were first made, so they say nothing about the import's.
  if (moments.length > 1) return { importId, at, savedFilmIds: [], lists: [], before: [], elsewhere: true };
  return {
    importId,
    at,
    savedFilmIds: saved.filter((film) => film.savedAt === at).map((film) => film.filmId),
    lists: lists
      .filter((list) => list.createdAt === at)
      .map((list) => ({ listId: list.id, source: "", filmIds: list.entries.filter((entry) => entry.addedAt === at).map((entry) => entry.film.filmId) })),
    before: [],
    elsewhere: true,
  };
}

/**
 * The note of one import, from the first of three places that has it:
 * 1. the account's own record of the import (`known`, read through lib/import/record-account.ts), which any
 *    browser the person signs in on can read,
 * 2. the note this browser kept when it ran the import,
 * 3. what the account's logs, Want to watch and lists show of it (recordFromAccount), for an import made before
 *    the account kept records, in a browser that did not run it.
 * Null when there is none of the three.
 */
function recordOf(all: Everything, importId: string, known: readonly ImportRecord[] = []): ImportRecord | null {
  return (
    known.find((one) => one.importId === importId) ??
    all.trail.imports.find((one) => one.importId === importId) ??
    recordFromAccount(all, importId)
  );
}

/**
 * The same, with the import's record in the trail when this browser had none (see recordFromAccount). An undo in an
 * account goes in steps, and the import's logs go first: noted before that, the steps after it still know the import.
 */
export function withRecord(before: Everything, importId: string): Everything {
  if (before.trail.imports.some((one) => one.importId === importId)) return before;
  const record = recordFromAccount(before, importId);
  if (!record) return before;
  return { ...before, trail: { ...before.trail, imports: [...before.trail.imports, record].slice(-IMPORT_UNDO_MAX) } };
}

/** The lists one import made that are still here, each with the films the person put in it themself. */
function madeListsHere(lists: FilmList[], record: ImportRecord): { list: FilmList; own: ListEntry[] }[] {
  return record.lists.flatMap((made) => {
    const list = findList(lists, made.listId);
    if (!list) return [];
    const filmIds = new Set(made.filmIds);
    return [{ list, own: list.entries.filter((entry) => !(filmIds.has(entry.film.filmId) && entry.addedAt === record.at)) }];
  });
}

/**
 * Takes back exactly what one import did: the logs it added, the watch dates it gave to
 * logs that had none, the films it put into Want to watch, the films it put into lists,
 * and the films it set aside.
 *
 * WHAT THE PERSON MADE STAYS, whichever browser this runs in:
 * - A log the import added that was changed since stays, and a log it filled in that was changed since is left
 *   as it is (undoLogs in lib/logs/mine.ts).
 * - A film in Want to watch goes only when the import put it there and it still carries the import's moment. One
 *   the person saved before the import, or took off and saved again, stays.
 * - A list the import made goes, unless the person has put films of their own in it. Then only the import's
 *   films leave it.
 *
 * `known` is what the account itself has noted of the person's imports. With the import's record among them, a
 * browser that did not run the import takes back all of this. Without it, such a browser works from what the
 * account shows of the import (recordFromAccount), which is less. See recordOf.
 */
export function undoWhole(before: Everything, importId: string, known: readonly ImportRecord[] = []): Everything {
  const record = recordOf(before, importId, known);
  const logs = undoLogs(before.logs, importId, record?.before ?? [], record?.filled ?? []);
  const trail: ImportTrail = {
    aside: before.trail.aside.filter((film) => film.importId !== importId),
    imports: before.trail.imports.filter((one) => one.importId !== importId),
  };
  const sameTrail = trail.aside.length === before.trail.aside.length && trail.imports.length === before.trail.imports.length;
  if (!record) return { ...before, logs, trail: sameTrail ? before.trail : trail };

  // What the import added carries the import's own moment. A film the person took off and saved again does not.
  const savedIds = new Set(record.savedFilmIds);
  const saved = before.saved.filter((film) => !(savedIds.has(film.filmId) && film.savedAt === record.at));

  let lists = before.lists;
  for (const { list, own } of madeListsHere(lists, record)) {
    if (own.length === 0) lists = deleteList(lists, list.id);
    else if (own.length !== list.entries.length) lists = lists.map((one) => (one === list ? { ...list, entries: own } : one));
  }

  // What a restore of our own download put back.
  const rest = { saved: saved.length === before.saved.length ? before.saved : saved, lists };
  return { logs, ...(record.restored ? takeBackRestored(rest.saved, rest.lists, record.restored) : rest), trail: sameTrail ? before.trail : trail };
}

/**
 * A film that was set aside has been found: `match` is the film it really is. It goes
 * everywhere it was waiting to go, as part of the import that set it aside, so undoing
 * that import still takes it back. `now` is only used when that import can no longer be undone.
 */
export function findAside(before: Everything, asideId: string, match: MatchedFilm, now: string, newId: () => string): Everything {
  const film = before.trail.aside.find((one) => one.id === asideId);
  if (!film) return before;
  const record = before.trail.imports.find((one) => one.importId === film.importId);
  const at = record?.at ?? now;
  const toSave = toSavedFilm(match);

  const found = addLogs(before.logs, toLogs(entriesOfAside(film), match), film.importId, at, newId);
  const logs = found.logs;

  let saved = before.saved;
  let savedFilmIds = record?.savedFilmIds ?? [];
  const isLogged = logs.some((one) => one.film.tmdbId === match.tmdbId);
  if (film.wanted && !isLogged && !hasSaved(saved, toSave) && !isListFull(saved)) {
    saved = addSaved(saved, toSave, at);
    savedFilmIds = [...savedFilmIds, toSave.filmId];
  }

  let lists = before.lists;
  let madeLists = record?.lists ?? [];
  for (const belongs of film.lists) {
    const list = findList(lists, belongs.listId);
    if (!list || hasFilm(list, toSave) || isFilmListFull(list)) continue;
    const entries = [...list.entries];
    entries.splice(Math.min(belongs.position, entries.length), 0, { film: toSave, note: belongs.note, addedAt: at });
    lists = lists.map((one) => (one === list ? { ...list, entries } : one));
    madeLists = madeLists.map((made) => (made.listId === list.id ? { ...made, filmIds: [...made.filmIds, toSave.filmId] } : made));
  }

  return {
    logs,
    saved,
    lists,
    trail: {
      aside: before.trail.aside.filter((one) => one !== film),
      imports: before.trail.imports.map((one) =>
        one === record
          ? { ...record, savedFilmIds, lists: madeLists, before: [...record.before, ...found.before], filled: [...(record.filled ?? []), ...found.filled] }
          : one,
      ),
    },
  };
}

/** Stops waiting for a film that was set aside. Nothing else changes. */
export function dismissAside(before: Everything, asideId: string): Everything {
  const aside = before.trail.aside.filter((film) => film.id !== asideId);
  return aside.length === before.trail.aside.length ? before : { ...before, trail: { ...before.trail, aside } };
}

/** What an import still has here, in numbers: what undoing it removes, and what that leaves. */
export type ImportCounts = {
  importId: string;
  /** The different films its logs are of, counting only the logs undo removes. */
  films: number;
  want: number;
  /** The lists it made that undo deletes. */
  lists: number;
  /** The logs the import gave a watch date that undo puts back as they were. */
  putBack: number;
  /** What undo leaves where it is, because the person has changed it since. */
  stays: {
    /** Logs the import added. */
    logs: number;
    /** Logs the import gave a watch date. */
    filled: number;
    /** Lists the import made that hold films the person added. The import's films leave them. */
    lists: number;
  };
  /** True when this browser did not run the import, so there may be more of it than this counts (see recordFromAccount). */
  elsewhere: boolean;
};

/** What one import still has here. */
function countsOf({ logs, saved, lists }: Everything, record: ImportRecord): ImportCounts {
  const savedIds = new Set(record.savedFilmIds);
  const restored = record.restored ? restoredStillHere(saved, lists, record.restored) : { want: 0, lists: 0, listsStaying: 0 };
  const made = madeListsHere(lists, record);
  const staying = made.filter(({ own }) => own.length > 0).length;
  const filled = filledByImport(logs, record.before, record.filled);
  return {
    importId: record.importId,
    films: filmsFromImport(logs, record.importId),
    want: saved.filter((film) => savedIds.has(film.filmId) && film.savedAt === record.at).length + restored.want,
    lists: made.length - staying + restored.lists,
    putBack: filled.putBack.length,
    stays: {
      logs: logs.filter((log) => log.importId === record.importId && log.edited).length,
      filled: filled.changedSince.length,
      lists: staying + restored.listsStaying,
    },
    elsewhere: record.elsewhere === true,
  };
}

/** What one import still has here, just before it is undone, so the screen can say what the undo removed and left. Null when nothing here is known to be its. */
export function importCounts(all: Everything, importId: string, known: readonly ImportRecord[] = []): ImportCounts | null {
  const record = recordOf(all, importId, known);
  return record ? countsOf(all, record) : null;
}

/** True when undoing the import would take something away. A list that stays still loses the films the import put in it. */
function hasSomethingToUndo(counts: ImportCounts): boolean {
  return counts.films + counts.want + counts.lists + counts.putBack + counts.stays.lists > 0;
}

/**
 * The most recent import that still has something here to take back, or null. `known` is what the account has
 * noted of the person's imports: its record of an import comes before this browser's own note of it (see recordOf).
 */
export function latestWholeImport(all: Everything, known: readonly ImportRecord[] = []): ImportCounts | null {
  const { logs, trail } = all;
  const inAccount = new Set(known.map((record) => record.importId));
  const records = [...trail.imports.filter((record) => !inAccount.has(record.importId)), ...known];
  // Newest first, by the moment of each import. Two with one moment keep the order they came in.
  const newestFirst = records.map((record, place) => ({ record, place })).sort((a, b) => b.record.at.localeCompare(a.record.at) || b.place - a.place);
  for (const { record } of newestFirst) {
    const counts = countsOf(all, record);
    if (hasSomethingToUndo(counts)) return counts;
  }
  // Logs from an import that left no record here: the newest such import, as the account shows it.
  const remembered = new Set(records.map((record) => record.importId));
  let newest: MyLog | null = null;
  for (const log of logs) {
    if (log.importId === undefined || log.edited || remembered.has(log.importId)) continue;
    if (!newest || log.loggedAt > newest.loggedAt) newest = log;
  }
  const record = newest?.importId ? recordFromAccount(all, newest.importId) : null;
  return record ? countsOf(all, record) : null;
}

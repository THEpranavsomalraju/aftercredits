import { z } from "zod";
import {
  LIST_DESCRIPTION_MAX_CHARS,
  LIST_FILMS_MAX,
  LIST_NAME_MAX_CHARS,
  LIST_NOTE_MAX_CHARS,
  LISTS_MAX,
} from "@/lib/config";
import { filmToSaveSchema, isSameFilm, type FilmRef, type FilmToSave } from "@/lib/saved/model";

// A person's own lists of films: a name, an order they chose, and a note on each film.
// Everything here is a plain function of what it is given. Nothing reads the clock
// or makes an id, so a new list's `id` and the moment `now` are always passed in.
// A function that changes nothing hands back the very same lists, so the caller can tell.

/** A list's id. Only letters, digits and dashes, because it is part of the list's address. */
export const listIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);

/** One film in a list. It carries the film's details, like a saved film, so a film with no page here still shows. */
export const listEntrySchema = z.object({
  film: filmToSaveSchema,
  /** Why the film is here. Empty when the person wrote nothing. */
  note: z.string().max(LIST_NOTE_MAX_CHARS),
  /** When it was added, as a full date and time: "2026-12-22T19:30:00.000Z". */
  addedAt: z.iso.datetime(),
});

export type ListEntry = z.infer<typeof listEntrySchema>;

// A stored list is checked in two steps, so one bad film does not lose the whole list.
const storedListSchema = z.object({
  id: listIdSchema,
  name: z.string().min(1).max(LIST_NAME_MAX_CHARS),
  description: z.string().max(LIST_DESCRIPTION_MAX_CHARS),
  /** True when the order is a ranking, so the films are numbered. */
  ranked: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  entries: z.array(z.unknown()),
});

export type FilmList = Omit<z.infer<typeof storedListSchema>, "entries"> & {
  /** The films, in the order the person put them. */
  entries: ListEntry[];
};

/** What the person types when they make a list. */
export type NewList = { id: string; name: string; description?: string; ranked?: boolean };

/** A name as it is kept: on one line, no space at either end, cut to the longest allowed. Empty when nothing was typed. */
export function tidyName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, LIST_NAME_MAX_CHARS).trim();
}

/** A description or a note as it is kept: no space at either end, cut to `maxChars`. Line breaks inside stay. */
export function tidyText(text: string, maxChars: number): string {
  return text.trim().slice(0, maxChars).trim();
}

export function findList(lists: FilmList[], listId: string): FilmList | undefined {
  return lists.find((list) => list.id === listId);
}

/** True when the person has as many lists as they may. */
export function hasEveryList(lists: FilmList[]): boolean {
  return lists.length >= LISTS_MAX;
}

/** True when the list holds as many films as it may. */
export function isListFull(list: FilmList): boolean {
  return list.entries.length >= LIST_FILMS_MAX;
}

export function hasFilm(list: FilmList, film: FilmRef): boolean {
  return positionOf(list, film) !== -1;
}

/** Where the film is in the list, counting from 0, or -1 when it is not there. */
export function positionOf(list: FilmList, film: FilmRef): number {
  return list.entries.findIndex((entry) => isSameFilm(entry.film, film));
}

/**
 * The lists with a new one in front. Nothing changes when the name is empty,
 * the id is not a list id or is taken, or the person has every list they may.
 */
export function createList(lists: FilmList[], list: NewList, now: string): FilmList[] {
  const name = tidyName(list.name);
  const idIsFree = listIdSchema.safeParse(list.id).success && !findList(lists, list.id);
  if (name === "" || !idIsFree || hasEveryList(lists)) return lists;

  const made: FilmList = {
    id: list.id,
    name,
    description: tidyText(list.description ?? "", LIST_DESCRIPTION_MAX_CHARS),
    ranked: list.ranked ?? false,
    createdAt: now,
    updatedAt: now,
    entries: [],
  };
  return [made, ...lists];
}

/**
 * Swaps one list for a changed copy, stamped with `now`. `change` returns the
 * new parts, or null to leave the list alone. Every function below is built on this.
 */
function changeList(
  lists: FilmList[],
  listId: string,
  now: string,
  change: (list: FilmList) => Partial<FilmList> | null,
): FilmList[] {
  const list = findList(lists, listId);
  const changed = list && change(list);
  if (!list || !changed) return lists;
  return lists.map((one) => (one === list ? { ...list, ...changed, updatedAt: now } : one));
}

/** Gives a list a new name. An empty name changes nothing. */
export function renameList(lists: FilmList[], listId: string, name: string, now: string): FilmList[] {
  const tidy = tidyName(name);
  return changeList(lists, listId, now, (list) => (tidy === "" || tidy === list.name ? null : { name: tidy }));
}

/** Sets a list's description. An empty one takes the description away. */
export function describeList(lists: FilmList[], listId: string, description: string, now: string): FilmList[] {
  const tidy = tidyText(description, LIST_DESCRIPTION_MAX_CHARS);
  return changeList(lists, listId, now, (list) => (tidy === list.description ? null : { description: tidy }));
}

/** Says whether a list's order is a ranking. */
export function setRanked(lists: FilmList[], listId: string, ranked: boolean, now: string): FilmList[] {
  return changeList(lists, listId, now, (list) => (ranked === list.ranked ? null : { ranked }));
}

/** The lists without one. The same lists come back when it was not there. */
export function deleteList(lists: FilmList[], listId: string): FilmList[] {
  return findList(lists, listId) ? lists.filter((list) => list.id !== listId) : lists;
}

/** Puts a film at the end of a list. Nothing changes when the film is already in it or the list is full. */
export function addFilm(lists: FilmList[], listId: string, film: FilmToSave, now: string): FilmList[] {
  return changeList(lists, listId, now, (list) =>
    hasFilm(list, film) || isListFull(list) ? null : { entries: [...list.entries, { film, note: "", addedAt: now }] },
  );
}

/** Takes a film out of a list, and its note with it. */
export function removeFilm(lists: FilmList[], listId: string, film: FilmRef, now: string): FilmList[] {
  return changeList(lists, listId, now, (list) =>
    hasFilm(list, film) ? { entries: list.entries.filter((entry) => !isSameFilm(entry.film, film)) } : null,
  );
}

/**
 * Moves a film to `position`, counting from 0, and shifts the films between.
 * A position past either end means that end. Nothing changes when the film is
 * not in the list or is already there.
 */
export function moveFilm(lists: FilmList[], listId: string, film: FilmRef, position: number, now: string): FilmList[] {
  return changeList(lists, listId, now, (list) => {
    const from = positionOf(list, film);
    const to = Math.max(0, Math.min(Math.trunc(position), list.entries.length - 1));
    if (from === -1 || from === to) return null;

    const entries = [...list.entries];
    const [moved] = entries.splice(from, 1);
    entries.splice(to, 0, moved);
    return { entries };
  });
}

/** Moves a film one place toward the top. */
export function moveFilmUp(lists: FilmList[], listId: string, film: FilmRef, now: string): FilmList[] {
  return moveFilmBy(lists, listId, film, -1, now);
}

/** Moves a film one place toward the bottom. */
export function moveFilmDown(lists: FilmList[], listId: string, film: FilmRef, now: string): FilmList[] {
  return moveFilmBy(lists, listId, film, 1, now);
}

function moveFilmBy(lists: FilmList[], listId: string, film: FilmRef, places: number, now: string): FilmList[] {
  const list = findList(lists, listId);
  const from = list ? positionOf(list, film) : -1;
  return from === -1 ? lists : moveFilm(lists, listId, film, from + places, now);
}

/** Sets the note on one film. An empty note takes it away. */
export function setNote(lists: FilmList[], listId: string, film: FilmRef, note: string, now: string): FilmList[] {
  const tidy = tidyText(note, LIST_NOTE_MAX_CHARS);
  return changeList(lists, listId, now, (list) => {
    const at = positionOf(list, film);
    if (at === -1 || list.entries[at].note === tidy) return null;
    return { entries: list.entries.map((entry, index) => (index === at ? { ...entry, note: tidy } : entry)) };
  });
}

/**
 * How many of a list's films the person has logged. `loggedFilmIds` holds the
 * ids of the films in their log. A film with no page here cannot be logged, so it never counts.
 */
export function watchedCount(list: FilmList, loggedFilmIds: ReadonlySet<string>): number {
  return list.entries.filter((entry) => loggedFilmIds.has(entry.film.filmId)).length;
}

/**
 * Where a dragged row would land, counting from 0 among the other rows.
 * `otherMiddles` is the vertical middle of every row except the dragged one,
 * top to bottom, and `pointerY` is the pointer on the same scale. The row
 * lands below every row whose middle the pointer has passed.
 */
export function dropPosition(otherMiddles: number[], pointerY: number): number {
  return otherMiddles.filter((middle) => middle < pointerY).length;
}

/**
 * Reads the lists as the browser kept them. Never throws: text that is not an
 * array gives no lists, a list that is not a list is dropped on its own, and so
 * is a film that is not a film, a film that is in its list twice, a second list
 * with the same id, and anything past the limits.
 */
export function parseLists(text: string | null): FilmList[] {
  let kept: unknown;
  try {
    kept = JSON.parse(text ?? "null");
  } catch {
    return [];
  }
  if (!Array.isArray(kept)) return [];

  const lists: FilmList[] = [];
  for (const item of kept) {
    const parsed = storedListSchema.safeParse(item);
    if (!parsed.success || findList(lists, parsed.data.id)) continue;

    const list: FilmList = { ...parsed.data, entries: [] };
    for (const item of parsed.data.entries) {
      const entry = listEntrySchema.safeParse(item);
      if (entry.success && !hasFilm(list, entry.data.film) && !isListFull(list)) list.entries.push(entry.data);
    }
    lists.push(list);
    if (hasEveryList(lists)) break;
  }
  return lists;
}

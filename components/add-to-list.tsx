"use client";

import { CheckIcon, ListPlusIcon } from "@phosphor-icons/react";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/button";
import { CheckRow } from "@/components/check-row";
import { Dialog } from "@/components/dialog";
import { TextInput } from "@/components/field";
import { PosterCorner } from "@/components/poster-corner";
import { LIST_NAME_MAX_CHARS } from "@/lib/config";
import { formatFilmCount } from "@/lib/format";
import { hasEveryList, hasFilm, isListFull, tidyName, type FilmList } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";
import type { FilmToSave } from "@/lib/saved/model";

type AddToListProps = {
  /** The film, with the few details a list keeps to draw it later. */
  film: FilmToSave;
};

/** How many of the lists hold the film. */
function listsWith(lists: FilmList[], film: FilmToSave): number {
  return lists.filter((list) => hasFilm(list, film)).length;
}

/** Opens the window that puts a film in the person's own lists. Quiet, like "Want to watch" beside it. */
export function AddToListButton({ film }: AddToListProps) {
  const { ready, lists } = useLists();
  // The window is only built once it has been asked for.
  const [asked, setAsked] = useState(false);
  const [open, setOpen] = useState(false);
  const holding = listsWith(lists, film);

  return (
    <>
      <Button
        variant={holding > 0 ? "outlined" : "quiet"}
        // The words are hidden until the lists have been read, so until then a screen reader gets the plain name.
        aria-label={ready ? undefined : "Add to a list"}
        onClick={() => {
          setAsked(true);
          setOpen(true);
        }}
        // As wide as “Want to watch” beside it, whatever it says, so the two line up when the row wraps.
        className="w-[168px] px-0"
      >
        {/* Until the lists have been read, the button keeps its place but says nothing, so it never shows the wrong word. */}
        <span className={`inline-flex items-center gap-1.5 ${ready ? "" : "invisible"}`}>
          {holding > 0 && <CheckIcon aria-hidden="true" weight="bold" className="size-4" />}
          {holding === 0 ? "Add to a list" : holding === 1 ? "In 1 list" : `In ${holding} lists`}
        </span>
      </Button>
      {asked && <AddToListWindow film={film} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The same choice as a small round button on a poster, under the "Want to watch" one. */
export function AddToListCorner({ film }: AddToListProps) {
  const { ready, lists } = useLists();
  const [asked, setAsked] = useState(false);
  const [open, setOpen] = useState(false);
  // Nothing is drawn until the lists have been read, like the button above it.
  if (!ready) return null;
  const holding = listsWith(lists, film);

  return (
    <>
      <PosterCorner
        second
        label={`Add ${film.title} to a list`}
        title={holding === 0 ? "Add to a list" : holding === 1 ? "In 1 list" : `In ${holding} lists`}
        onClick={() => {
          setAsked(true);
          setOpen(true);
        }}
      >
        <ListPlusIcon weight="bold" className="size-4" />
      </PosterCorner>
      {asked && <AddToListWindow film={film} open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

type AddToListWindowProps = AddToListProps & { open: boolean; onClose: () => void };

/**
 * The person's lists as rows to tick, and a field that starts a new list with
 * this film in it. Every change is kept at once, so there is nothing to save.
 */
function AddToListWindow({ film, open, onClose }: AddToListWindowProps) {
  const { lists, create, addFilm, removeFilm } = useLists();
  const [name, setName] = useState("");
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");
  const nameId = useId();
  const noMoreLists = hasEveryList(lists);

  function toggle(list: FilmList, add: boolean) {
    if (add) addFilm(list.id, film);
    else removeFilm(list.id, film);
    setSaid(add ? `Added to ${list.name}.` : `Removed from ${list.name}.`);
  }

  function createWithFilm(event: FormEvent) {
    event.preventDefault();
    const made = create({ name }, film);
    if (!made) return;
    setSaid(`Made ${tidyName(name)} and added ${film.title}.`);
    setName("");
  }

  return (
    <Dialog open={open} onClose={onClose} title="Add to a list">
      <p className="text-soft [overflow-wrap:anywhere]">
        {film.title}
        {film.year !== undefined && `, ${film.year}`}
      </p>

      {lists.length === 0 ? (
        <p className="mt-4 max-w-[46ch] text-soft">You have no lists yet. Name one below and this film starts it.</p>
      ) : (
        <ul className="mt-3 max-h-[min(46dvh,340px)] overflow-y-auto border-y border-line py-1.5">
          {lists.map((list) => {
            const inList = hasFilm(list, film);
            const full = isListFull(list) && !inList;
            return (
              <li key={list.id}>
                <CheckRow
                  label={list.name}
                  explanation={full ? "This list is full" : list.entries.length === 0 ? "No films yet" : formatFilmCount(list.entries.length)}
                  checked={inList}
                  disabled={full}
                  onChange={(add) => toggle(list, add)}
                />
              </li>
            );
          })}
        </ul>
      )}

      {noMoreLists ? (
        <p className="mt-4 max-w-[46ch] text-sm text-soft">
          You have as many lists as fit in this browser for now. Delete one to start another.
        </p>
      ) : (
        <form onSubmit={createWithFilm} className="mt-4">
          <label htmlFor={nameId} className="text-sm text-soft">
            New list
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <TextInput
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={LIST_NAME_MAX_CHARS}
              placeholder="Name it"
              autoComplete="off"
              className="min-w-0 flex-[1_1_200px]"
            />
            <Button type="submit" variant="quiet" disabled={tidyName(name) === ""}>
              Create and add
            </Button>
          </div>
        </form>
      )}

      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </Dialog>
  );
}

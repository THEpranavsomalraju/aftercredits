"use client";

import { XIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/button";
import { CheckRow } from "@/components/check-row";
import { Dialog } from "@/components/dialog";
import { TextInput, Textarea } from "@/components/field";
import { FilmPicker, nameOf } from "@/components/film-picker";
import { ListsNotSaved } from "@/components/lists-not-saved";
import { Poster } from "@/components/poster";
import { LIST_DESCRIPTION_MAX_CHARS, LIST_FILMS_MAX, LIST_NAME_MAX_CHARS } from "@/lib/config";
import { formatFilmCount } from "@/lib/format";
import { hasFilm, tidyName, type FilmList } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";
import { isSameFilm, type FilmToSave } from "@/lib/saved/model";

type ListWindowProps = {
  open: boolean;
  onClose: () => void;
  /** The list to change. Without one, the window makes a new list. */
  list?: FilmList;
  /** Where the keyboard starts: the name, or the film search for a list that only wants films. */
  startAt?: "name" | "search";
};

/**
 * A list in one window: its name, its description, whether it is ranked, and its films, found with the same
 * search the log window has. Pressing a film found ticks it and puts it in the row of picked films, and pressing
 * it again takes it out. The same window makes a new list and changes one. Give it a new `key` each time it
 * opens, so it starts from the list as it is.
 *
 * Nothing is kept until "Create list" or "Save": the list and all its films then go in one write (`put` in
 * lib/lists/use-lists.ts). Where an account keeps the lists, the window stays open until the server has answered.
 * A film the account did not take stays in the row, marked, and the reason stands by the button.
 */
export function ListWindow({ open, onClose, list, startAt = "name" }: ListWindowProps) {
  const { put } = useLists();
  // A new list's id is made once for this opening, so a second press after no answer makes the same list and not another.
  const [listId] = useState(() => list?.id ?? crypto.randomUUID());
  const [name, setName] = useState(list?.name ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [ranked, setRanked] = useState(list?.ranked ?? false);
  const [picked, setPicked] = useState<FilmToSave[]>(() => list?.entries.map((entry) => entry.film) ?? []);
  /** The films the last save did not add. */
  const [notAdded, setNotAdded] = useState<FilmToSave[]>([]);
  const [saving, setSaving] = useState(false);
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");
  const body = useRef<HTMLDivElement>(null);
  // True when the last press was a finger. A finger's keyboard would cover the films, so it is not called back up.
  const byTouch = useRef(false);

  const isPicked = (film: FilmToSave) => picked.some((one) => isSameFilm(one, film));
  const isFull = picked.length >= LIST_FILMS_MAX;
  const canSave = tidyName(name) !== "" && !saving;

  // The browser's dialog puts the keyboard on the field marked autofocus when it opens.
  useEffect(() => {
    const field = body.current?.querySelector<HTMLElement>(startAt === "search" ? 'input[type="search"]' : "input");
    field?.setAttribute("autofocus", "");
    field?.focus();
  }, [startAt]);

  function toggle(film: FilmToSave) {
    const taken = isPicked(film);
    setPicked(taken ? picked.filter((one) => !isSameFilm(one, film)) : [...picked, film]);
    setNotAdded(notAdded.filter((one) => !isSameFilm(one, film)));
    setSaid(taken ? `${film.title} removed.` : `${film.title} added.`);
    if (byTouch.current) return;
    // Back to the search, with what was typed selected, so the next search can be typed at once.
    const search = body.current?.querySelector<HTMLInputElement>('input[type="search"]');
    search?.focus();
    search?.select();
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    const { kept, list: saved } = await put(listId, { name, description, ranked }, picked);
    setSaving(false);
    const missing = saved ? picked.filter((film) => !hasFilm(saved, film)) : [];
    setNotAdded(missing);
    // The reason is on screen (ListsNotSaved). The window stays as it was, so the same press can be made again.
    if (!kept || missing.length > 0) return;
    onClose();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={list ? "Edit list" : "New list"}>
      {/* Not a form: Enter in the search picks a film, and must never save the list. */}
      <div ref={body} onKeyDown={onKeyDown} onPointerDown={(event) => (byTouch.current = event.pointerType === "touch")} className="mt-2 grid gap-3">
        <TextInput
          aria-label="Name"
          placeholder="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={LIST_NAME_MAX_CHARS}
          autoComplete="off"
          required
        />
        <Textarea
          aria-label="Description (optional)"
          placeholder="Description (optional)"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={LIST_DESCRIPTION_MAX_CHARS}
          rows={2}
          className="min-h-[72px]!"
        />
        <CheckRow label="Ranked" checked={ranked} onChange={setRanked} />

        {picked.length > 0 && (
          <div>
            <p className="text-sm text-soft tabular-nums">{formatFilmCount(picked.length)}</p>
            <ul aria-label="Films in this list" className="mt-2 flex flex-wrap gap-2">
              {picked.map((film) => {
                const failed = notAdded.some((one) => isSameFilm(one, film));
                return (
                  <li key={film.filmId} className="w-12">
                    <button
                      type="button"
                      aria-label={`Remove ${nameOf(film)}${failed ? ", not added" : ""}`}
                      title={film.title}
                      onClick={() => toggle(film)}
                      className={`group relative block w-full cursor-pointer rounded-poster ${failed ? "outline-2 outline-offset-2 outline-ink outline-dashed" : ""}`}
                    >
                      <Poster title={film.title} src={film.poster} color={film.accent} sizes="48px" decorative />
                      <span
                        aria-hidden="true"
                        className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-ink text-bg opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"
                      >
                        <XIcon weight="bold" className="size-3" />
                      </span>
                    </button>
                    {failed && <p className="mt-1 text-xs leading-tight">Not added</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <FilmPicker
          label="Search films to add"
          takesFocus={false}
          isPicked={isPicked}
          whyNot={() => (isFull ? "this list is full" : null)}
          onPick={toggle}
        />
      </div>

      {/* The buttons stay at the bottom of the window however many films the search found. */}
      <div className="sticky -bottom-[22px] -mx-[22px] mt-4 -mb-[22px] border-t border-line bg-bg px-[22px] py-4">
        <ListsNotSaved className="mb-3" />
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => void save()} disabled={!canSave}>
            {list ? "Save" : "Create list"}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>

      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </Dialog>
  );
}

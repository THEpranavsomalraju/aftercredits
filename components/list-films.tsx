"use client";

import { ArrowDownIcon, ArrowUpIcon, CheckIcon, DotsSixVerticalIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { Textarea } from "@/components/field";
import { Poster } from "@/components/poster";
import { LIST_NOTE_MAX_CHARS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { dropPosition, type FilmList, type ListEntry } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";
import { pageScale } from "@/lib/page-scale";

/** While a row is dragged this close to the top or bottom of the window, in pixels, the page scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far the page scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;

/** The controls on a row that focus can be sent to. */
type RowControl = "up" | "down" | "note" | "remove";

/** A row being dragged. Positions count from 0. `dy` is how far the row has been carried, in screen pixels. */
type Drag = { filmId: string; from: number; to: number; dy: number };

/** Where a drag began. Heights are measured from the top of the page, so they still hold after scrolling. */
type DragStart = {
  filmId: string;
  from: number;
  /** Where the pointer was. */
  pointerY: number;
  /** The top and the height of the row that was picked up. */
  rowTop: number;
  rowHeight: number;
  /** The pointer's latest height in the window, for scrolling. */
  clientY: number;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
};

const textControl =
  "min-h-11 cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 " +
  "transition-colors duration-150 ease-out hover:text-ink sm:min-h-9";
const arrowControl =
  "grid size-11 cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out " +
  "hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-30 sm:size-9";

type ListFilmsProps = { list: FilmList; loggedFilmIds: ReadonlySet<string> };

/**
 * The films of one list, as rows with room for a note. A row can be moved
 * with its "Move up" and "Move down" buttons, or dragged by its handle with a
 * mouse or a finger. Every move is read out to a screen reader.
 */
export function ListFilms({ list, loggedFilmIds }: ListFilmsProps) {
  const { removeFilm, moveFilm, moveFilmUp, moveFilmDown, setNote } = useLists();
  const entries = list.entries;
  const count = entries.length;

  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");
  // The film whose note is being written, and how many times the note window has opened. Each opening starts fresh.
  const [noteFor, setNoteFor] = useState<ListEntry | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteOpening, setNoteOpening] = useState(0);
  const [drag, setDrag] = useState<Drag | null>(null);

  const rowsRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<DragStart | null>(null);
  // The control to put focus on once the rows have been drawn again, after a move or a removal.
  const focusNext = useRef<{ filmId: string; control: RowControl } | "rows" | null>(null);

  // A moved row is drawn in a new place, and a removed row is gone, so focus is put back by hand.
  useEffect(() => {
    const next = focusNext.current;
    const rows = rowsRef.current;
    if (!next || !rows) return;
    focusNext.current = null;
    if (next === "rows") return rows.focus();
    const row = [...rows.querySelectorAll<HTMLElement>("[data-film]")].find((one) => one.dataset.film === next.filmId);
    row?.querySelector<HTMLElement>(`[data-control="${next.control}"]`)?.focus();
  });

  function announceMove(entry: ListEntry, position: number) {
    setSaid(`${entry.film.title} moved to position ${formatCount(position + 1)} of ${formatCount(count)}.`);
  }

  /** Moves a row one place with its button, and keeps focus on a button of the same row. */
  function step(entry: ListEntry, from: number, places: -1 | 1) {
    const to = from + places;
    if (places === -1) moveFilmUp(list.id, entry.film);
    else moveFilmDown(list.id, entry.film);
    announceMove(entry, to);
    // At either end the button just pressed turns off, so focus goes to the other one.
    const control = to === 0 ? "down" : to === count - 1 ? "up" : places === -1 ? "up" : "down";
    focusNext.current = { filmId: entry.film.filmId, control };
  }

  function remove(entry: ListEntry, at: number) {
    removeFilm(list.id, entry.film);
    setSaid(`${entry.film.title} removed from the list.`);
    // Focus goes to the row that takes this one's place, or the one before it, so it is never lost.
    const neighbor = entries[at + 1] ?? entries[at - 1];
    focusNext.current = neighbor ? { filmId: neighbor.film.filmId, control: "remove" } : "rows";
  }

  /** The dragged row's place and offset when the pointer is at `clientY`, a height in the window. */
  function dragAt(start: DragStart, clientY: number): Drag {
    const rows = rowsRef.current;
    if (!rows) return { filmId: start.filmId, from: start.from, to: start.from, dy: 0 };

    // The row follows the pointer, but never leaves the list.
    const list = rows.getBoundingClientRect();
    const listTop = list.top + window.scrollY;
    const highest = listTop - start.rowTop;
    const lowest = listTop + list.height - (start.rowTop + start.rowHeight);
    const dy = Math.max(highest, Math.min(clientY + window.scrollY - start.pointerY, lowest));

    const others = [...rows.querySelectorAll<HTMLElement>("[data-film]")].filter((row) => row.dataset.film !== start.filmId);
    const middles = others.map((row) => {
      const box = row.getBoundingClientRect();
      return box.top + window.scrollY + box.height / 2;
    });
    const rowMiddle = start.rowTop + start.rowHeight / 2 + dy;
    return { filmId: start.filmId, from: start.from, to: dropPosition(middles, rowMiddle), dy };
  }

  /** Runs on every frame of a drag. Scrolls the page while the pointer is held near its top or bottom. */
  function scrollNearEdge() {
    const start = dragStart.current;
    if (!start) return;
    const before = window.scrollY;
    if (start.clientY < SCROLL_EDGE_PX) window.scrollBy({ top: -SCROLL_STEP_PX, behavior: "instant" });
    if (start.clientY > window.innerHeight - SCROLL_EDGE_PX) window.scrollBy({ top: SCROLL_STEP_PX, behavior: "instant" });
    // The pointer did not move, but the rows under it did.
    if (window.scrollY !== before) setDrag(dragAt(start, start.clientY));
    start.frame = requestAnimationFrame(scrollNearEdge);
  }

  function startDrag(event: PointerEvent<HTMLElement>, entry: ListEntry, from: number) {
    // Only the main mouse button, a finger or a pen starts a drag, and only one at a time.
    if (event.button !== 0 || dragStart.current) return;
    const row = event.currentTarget.closest<HTMLElement>("[data-film]");
    if (!row) return;
    // Keeps the mouse from selecting text on the way.
    event.preventDefault();
    // Every later move and the release now come to the handle, wherever the pointer goes.
    event.currentTarget.setPointerCapture(event.pointerId);

    const box = row.getBoundingClientRect();
    dragStart.current = {
      filmId: entry.film.filmId,
      from,
      pointerY: event.clientY + window.scrollY,
      rowTop: box.top + window.scrollY,
      rowHeight: box.height,
      clientY: event.clientY,
      frame: requestAnimationFrame(scrollNearEdge),
    };
    setDrag({ filmId: entry.film.filmId, from, to: from, dy: 0 });
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const start = dragStart.current;
    if (!start) return;
    start.clientY = event.clientY;
    setDrag(dragAt(start, event.clientY));
  }

  /** Ends a drag. The row is only moved when `drop` is true: letting go drops it, anything else puts it back. */
  function endDrag(drop: boolean, clientY = 0) {
    const start = dragStart.current;
    if (!start) return;
    cancelAnimationFrame(start.frame);
    dragStart.current = null;
    setDrag(null);

    const entry = entries[start.from];
    const to = drop ? dragAt(start, clientY).to : start.from;
    if (!entry || to === start.from) return;
    moveFilm(list.id, entry.film, to);
    announceMove(entry, to);
  }

  // While a row is being dragged, the Escape key puts it back.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      const start = dragStart.current;
      if (start) cancelAnimationFrame(start.frame);
      dragStart.current = null;
      setDrag(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  // The line that shows where the dragged row would land: above one of the other rows, or under the last.
  const others = drag ? entries.filter((entry) => entry.film.filmId !== drag.filmId) : [];
  const moved = drag !== null && drag.to !== drag.from;
  const lineAbove = moved ? others[drag.to]?.film.filmId : undefined;
  const lineBelow = moved && drag.to >= others.length ? others.at(-1)?.film.filmId : undefined;

  // A ranked list is a numbered list. The numbers are drawn by hand, so the browser's own are turned off.
  const Rows = list.ranked ? "ol" : "ul";

  return (
    <>
      <div ref={rowsRef} tabIndex={-1} className={`mt-7 border-t border-line outline-none ${dragging ? "select-none" : ""}`}>
        <Rows role="list">
          {entries.map((entry, at) => {
            const { film } = entry;
            const carried = drag?.filmId === film.filmId;
            return (
              <li
                key={film.filmId}
                data-film={film.filmId}
                className={`relative flex items-start gap-x-3 border-b border-line py-3 sm:gap-x-4 ${
                  carried ? "z-10 rounded-button bg-raised" : ""
                }`}
                // The row is drawn in the page's own pixels, which a big screen enlarges.
                style={carried ? { transform: `translateY(${drag.dy / pageScale()}px)` } : undefined}
              >
                {lineAbove === film.filmId && <DropLine edge="top" />}
                {lineBelow === film.filmId && <DropLine edge="bottom" />}

                {/* Only a pointer uses the handle. The keyboard and screen readers have the two move buttons. */}
                <span
                  aria-hidden="true"
                  title="Drag to reorder"
                  onPointerDown={(event) => startDrag(event, entry, at)}
                  onPointerMove={moveDrag}
                  onPointerUp={(event) => endDrag(true, event.clientY)}
                  onPointerCancel={() => endDrag(false)}
                  // touch-none keeps a finger on the handle from scrolling the page instead.
                  className={`-ml-2 grid h-[66px] w-7 shrink-0 touch-none place-items-center text-soft select-none [-webkit-touch-callout:none] hover:text-ink ${
                    carried ? "cursor-grabbing text-ink" : "cursor-grab"
                  }`}
                >
                  <DotsSixVerticalIcon weight="bold" className="size-5" />
                </span>

                {list.ranked && (
                  <span aria-hidden="true" className="-ml-1 min-w-[2ch] pt-[21px] text-right text-soft tabular-nums sm:-ml-2">
                    {formatCount(at + 1)}
                  </span>
                )}

                <div className="w-11 shrink-0">
                  <Poster title={film.title} src={film.poster} color={film.accent} sizes="44px" decorative />
                </div>

                <div className="min-w-0 flex-1">
                  <h2 className="leading-snug font-semibold [overflow-wrap:anywhere]">
                    {film.inCatalogue ? (
                      <Link href={`/films/${film.filmId}` as Route} className="tap-room hover:underline">
                        {film.title}
                      </Link>
                    ) : (
                      film.title
                    )}
                  </h2>
                  <p className="flex flex-wrap items-center gap-x-3 text-sm text-soft tabular-nums">
                    {film.year}
                    {loggedFilmIds.has(film.filmId) && (
                      <span className="inline-flex items-center gap-1">
                        <CheckIcon aria-hidden="true" weight="bold" className="size-3.5" />
                        Watched
                      </span>
                    )}
                  </p>
                  {entry.note && (
                    <p className="mt-1.5 max-w-[58ch] font-read text-[17px] leading-relaxed text-pretty whitespace-pre-line [overflow-wrap:anywhere]">
                      {entry.note}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-x-4">
                    <button
                      type="button"
                      data-control="note"
                      aria-label={`${entry.note ? "Edit note" : "Add a note"} on ${film.title}`}
                      onClick={() => {
                        setNoteFor(entry);
                        setNoteOpening(noteOpening + 1);
                        setNoteOpen(true);
                      }}
                      className={textControl}
                    >
                      {entry.note ? "Edit note" : "Add a note"}
                    </button>
                    <button
                      type="button"
                      data-control="remove"
                      aria-label={`Remove ${film.title} from the list`}
                      onClick={() => remove(entry, at)}
                      className={textControl}
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="flex shrink-0 max-sm:flex-col">
                  <button
                    type="button"
                    data-control="up"
                    aria-label={`Move ${film.title} up`}
                    title="Move up"
                    disabled={at === 0}
                    onClick={() => step(entry, at, -1)}
                    className={arrowControl}
                  >
                    <ArrowUpIcon aria-hidden="true" weight="bold" className="size-4" />
                  </button>
                  <button
                    type="button"
                    data-control="down"
                    aria-label={`Move ${film.title} down`}
                    title="Move down"
                    disabled={at === count - 1}
                    onClick={() => step(entry, at, 1)}
                    className={arrowControl}
                  >
                    <ArrowDownIcon aria-hidden="true" weight="bold" className="size-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </Rows>
      </div>

      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {noteFor && (
        <NoteWindow
          key={noteOpening}
          open={noteOpen}
          entry={noteFor}
          onClose={() => setNoteOpen(false)}
          onSave={(note) => {
            setNote(list.id, noteFor.film, note);
            setSaid(note.trim() === "" ? `Note on ${noteFor.film.title} removed.` : `Note on ${noteFor.film.title} saved.`);
          }}
        />
      )}
    </>
  );
}

/** The line across the list that shows where a dragged row would land. It lies over the rule between two rows, and over the row being carried. */
function DropLine({ edge }: { edge: "top" | "bottom" }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 z-20 h-0.5 rounded-full bg-ink ${edge === "top" ? "-top-px" : "-bottom-px"}`}
    />
  );
}

type NoteWindowProps = {
  open: boolean;
  entry: ListEntry;
  onClose: () => void;
  /** Called with the note when the person keeps it. The window then closes. */
  onSave: (note: string) => void;
};

/** A window to write why one film is in the list. Give it a new `key` each time it opens. */
function NoteWindow({ open, entry, onClose, onSave }: NoteWindowProps) {
  const [note, setNote] = useState(entry.note);

  function save(event: FormEvent) {
    event.preventDefault();
    onSave(note);
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} title={`Note on ${entry.film.title}`}>
      <form onSubmit={save} className="mt-2">
        <Textarea
          aria-label="Why is this film in the list?"
          placeholder="Why is this film in the list?"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={LIST_NOTE_MAX_CHARS}
          className="min-h-28! font-read text-[17px]!"
        />
        <p className="mt-1.5 text-sm text-soft tabular-nums">
          {formatCount(note.length)} of {formatCount(LIST_NOTE_MAX_CHARS)} characters
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="submit">Save note</Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { BillPair } from "@/components/double-bill-pair";
import { Textarea, TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { DOUBLE_BILL_LINE_MAX_CHARS, DOUBLE_BILLS_MAX, SEARCH_MAX_CHARS } from "@/lib/config";
import { hasEveryBill, pairProblem, tidyLine, type DoubleBill } from "@/lib/double-bills/model";
import { useDoubleBills } from "@/lib/double-bills/use-double-bills";
import { formatCount } from "@/lib/format";
import { findFilmsToLog } from "@/lib/logs/actions";
import type { PickedFilm } from "@/lib/logs/log";
import type { FilmToSave } from "@/lib/saved/model";

// How long to wait after the last keystroke before searching, in milliseconds.
const TYPING_PAUSE = 250;

const textControl =
  "min-h-11 cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 " +
  "transition-colors duration-150 ease-out hover:text-ink sm:min-h-9";

/** "The Long Quiet, 1974", or only the title when the year is not known. */
function nameOf(film: FilmToSave): string {
  return film.year === undefined ? film.title : `${film.title}, ${film.year}`;
}

/** A film from the search, as a bill keeps it. Every film the search gives has a page here. */
function toBillFilm(film: PickedFilm): FilmToSave {
  return {
    filmId: film.id,
    title: film.title,
    inCatalogue: true,
    year: film.year,
    poster: film.poster,
    accent: film.accent,
  };
}

/**
 * Puts the keyboard at the start of a step: its first field, or its first button.
 * The browser's dialog reads the autofocus mark when the window opens, and
 * focus() covers a step that appears while the window is already open.
 */
function focusStep(step: HTMLElement | null) {
  const target = step?.querySelector<HTMLElement>("input, textarea") ?? step?.querySelector<HTMLElement>("a[href], button");
  target?.setAttribute("autofocus", "");
  target?.focus();
}

type ProgrammeWindowProps = {
  open: boolean;
  onClose: () => void;
  /** A film already in place as the one that plays first, when the window is opened from that film's page. */
  startWith?: FilmToSave;
  /** Called with the new bill's id and its two films once the bill is kept. The window then closes. */
  onAdded?: (billId: string, first: FilmToSave, second: FilmToSave) => void;
};

/**
 * The window that programmes a double bill, in three steps: pick the film that
 * plays first, pick the one that plays with it, then write the line.
 * Give it a new `key` each time it opens, so it starts fresh.
 */
export function ProgrammeWindow({ open, onClose, startWith, onAdded }: ProgrammeWindowProps) {
  const { bills, add } = useDoubleBills();
  const [first, setFirst] = useState<FilmToSave | null>(startWith ?? null);
  const [second, setSecond] = useState<FilmToSave | null>(null);
  const [line, setLine] = useState("");
  // Decided once, as the window opens, so adding the last bill does not flash this message on the way out.
  const [full] = useState(hasEveryBill(bills));

  function keep() {
    const billId = first && second ? add(first, second, line) : null;
    if (!first || !second || !billId) return;
    onAdded?.(billId, first, second);
    onClose();
  }

  return (
    <Dialog open={open} onClose={onClose} title="Programme a double bill">
      {full ? (
        <div ref={focusStep}>
          <p className="max-w-[46ch] text-soft">
            Your profile holds {formatCount(DOUBLE_BILLS_MAX)} double bills, and you have programmed all of them. Remove
            one to make room for another.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            {/* On the profile itself the bills are right behind the window, so the link is only for other pages. */}
            {startWith && (
              <Link href="/profile#double-bills" className={`${textControl} inline-flex items-center`}>
                See your double bills
              </Link>
            )}
            <Button variant="quiet" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      ) : !first ? (
        <PickStep key="first" label="Search for the film that plays first" intro="Pick the film that plays first." onPick={setFirst} />
      ) : !second ? (
        <>
          <div className="mt-1 mb-3.5 flex items-center gap-3">
            <span className="w-9 shrink-0">
              <Poster title={first.title} src={first.poster} color={first.accent} sizes="36px" decorative />
            </span>
            <p className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
              <span className="block text-sm text-soft">Plays first</span>
              {nameOf(first)}
            </p>
            <button type="button" onClick={() => setFirst(null)} className={textControl} aria-label="Change the film that plays first">
              Change
            </button>
          </div>
          <PickStep
            key="second"
            label={`Search for the film to pair with ${first.title}`}
            intro="Now pick the film to pair it with."
            // A film cannot play with itself, and a pair is only kept once.
            whyNot={(film) => {
              const problem = pairProblem(bills, first, film);
              if (problem === "same film") return "the film you already picked";
              if (problem === "already paired") return "already paired with it";
              return null;
            }}
            onPick={setSecond}
          />
        </>
      ) : (
        <LineStep
          first={first}
          second={second}
          line={line}
          onLine={setLine}
          onSwap={() => {
            setFirst(second);
            setSecond(first);
          }}
          action="Add double bill"
          onKeep={keep}
          onClose={onClose}
          extra={
            <button type="button" onClick={() => setSecond(null)} className={textControl}>
              Pick another second film
            </button>
          }
        />
      )}
    </Dialog>
  );
}

type EditWindowProps = {
  open: boolean;
  onClose: () => void;
  bill: DoubleBill;
  /** Called after the bill is removed. The window then closes. */
  onRemoved: (bill: DoubleBill) => void;
  /** Called after a changed line or order is kept. The window then closes. */
  onSaved: (bill: DoubleBill) => void;
};

/**
 * The window that changes one double bill: its line, which film plays first,
 * or whether it stays at all. Give it a new `key` each time it opens.
 */
export function EditBillWindow({ open, onClose, bill, onRemoved, onSaved }: EditWindowProps) {
  const { editLine, swap, remove } = useDoubleBills();
  const [line, setLine] = useState(bill.line);
  // The order only changes for real when the person saves.
  const [swapped, setSwapped] = useState(false);

  return (
    <Dialog open={open} onClose={onClose} title="Edit double bill">
      <LineStep
        first={swapped ? bill.second : bill.first}
        second={swapped ? bill.first : bill.second}
        line={line}
        onLine={setLine}
        onSwap={() => setSwapped(!swapped)}
        action="Save"
        onKeep={() => {
          if (swapped) swap(bill.id);
          editLine(bill.id, line);
          onSaved(bill);
          onClose();
        }}
        onClose={onClose}
        extra={
          <button
            type="button"
            onClick={() => {
              remove(bill.id);
              onRemoved(bill);
              onClose();
            }}
            className={textControl}
          >
            Remove this double bill
          </button>
        }
      />
    </Dialog>
  );
}

type PickStepProps = {
  /** What the search field is for, read out by a screen reader. */
  label: string;
  /** One line above the search that says what to pick. */
  intro: string;
  /** Why a film cannot be picked, in a few words, or null when it can. */
  whyNot?: (film: FilmToSave) => string | null;
  onPick: (film: FilmToSave) => void;
};

/** A search and the films it finds, as posters to press. It is the search the log window uses. Favourites are picked with it too. */
export function PickStep({ label, intro, whyNot, onPick }: PickStepProps) {
  // null means the first films have not arrived yet.
  const [films, setFilms] = useState<FilmToSave[] | null>(null);
  const [failed, setFailed] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Each search gets a number, so a slow old answer cannot replace a newer one.
  const latest = useRef(0);

  async function search(q: string) {
    const mine = ++latest.current;
    try {
      const found = await findFilmsToLog(q);
      if (mine !== latest.current) return;
      setFilms(found.map(toBillFilm));
      setFailed(false);
    } catch {
      if (mine === latest.current) setFailed(true);
    }
  }

  // The step opens with a first set of films, before the person types anything.
  useEffect(() => {
    findFilmsToLog("").then(
      (found) => {
        // Skip it when the person has already searched for something.
        if (latest.current === 0) setFilms(found.map(toBillFilm));
      },
      () => {
        if (latest.current === 0) setFailed(true);
      },
    );
    return () => clearTimeout(typingTimer.current);
  }, []);

  return (
    <div ref={focusStep}>
      <p className="mb-2.5 text-soft">{intro}</p>
      <TextInput
        type="search"
        aria-label={label}
        placeholder="Search films"
        maxLength={SEARCH_MAX_CHARS}
        autoComplete="off"
        onChange={(event) => {
          const q = event.target.value;
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(() => void search(q), TYPING_PAUSE);
        }}
      />
      <div aria-live="polite" className="mt-3.5 min-h-40">
        {failed ? (
          <p className="text-soft">The search did not load. Check your connection and type again.</p>
        ) : films === null ? (
          <p className="sr-only">Loading films</p>
        ) : films.length === 0 ? (
          <p className="text-soft">No film with that title.</p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-3">
            {films.map((film) => {
              const reason = whyNot?.(film) ?? null;
              return (
                <li key={film.filmId}>
                  <button
                    type="button"
                    aria-label={reason ? `${nameOf(film)}, ${reason}` : nameOf(film)}
                    title={reason ? `${film.title}: ${reason}` : undefined}
                    disabled={reason !== null}
                    onClick={() => onPick(film)}
                    className="block w-full cursor-pointer rounded-poster text-left transition-[scale] duration-150 ease-out active:scale-[0.97] disabled:cursor-default disabled:opacity-30"
                  >
                    <Poster title={film.title} src={film.poster} color={film.accent} sizes="120px" decorative />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

type LineStepProps = {
  first: FilmToSave;
  second: FilmToSave;
  line: string;
  onLine: (line: string) => void;
  onSwap: () => void;
  /** The words on the button that keeps the bill. */
  action: string;
  onKeep: () => void;
  onClose: () => void;
  /** One more quiet control, set under the pair. */
  extra: ReactNode;
};

/** The pair as it will look, a way to turn it around, and the field for the line. */
function LineStep({ first, second, line, onLine, onSwap, action, onKeep, onClose, extra }: LineStepProps) {
  const lineId = useId();
  const countId = useId();
  // Read out when the order changes, because the posters trading places is only seen.
  const [said, setSaid] = useState("");
  const empty = tidyLine(line) === "";

  function keep(event: FormEvent) {
    event.preventDefault();
    if (!empty) onKeep();
  }

  return (
    <form
      ref={focusStep}
      onSubmit={keep}
      className="mt-2 grid gap-x-6 gap-y-4 min-[520px]:grid-cols-[minmax(0,200px)_minmax(0,1fr)]"
    >
      <div className="max-[519px]:max-w-[200px]">
        <BillPair first={first} second={second} sizes="100px" />
        <p className="mt-2 text-sm leading-snug [overflow-wrap:anywhere]">
          {nameOf(first)}
          <span className="block text-soft">with</span>
          {nameOf(second)}
        </p>
      </div>

      <div className="min-w-0">
        <label htmlFor={lineId} className="font-semibold">
          Why do these two belong together?
        </label>
        <Textarea
          id={lineId}
          value={line}
          onChange={(event) => onLine(event.target.value)}
          // Enter keeps the bill, because the line is a single line.
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
          maxLength={DOUBLE_BILL_LINE_MAX_CHARS}
          placeholder="Something plain is fine, such as “same director”."
          aria-describedby={countId}
          required
          className="mt-1.5 min-h-24! resize-none! font-read text-[17px]!"
        />
        <p id={countId} className="mt-1.5 text-sm text-soft tabular-nums">
          {formatCount(line.length)} of {formatCount(DOUBLE_BILL_LINE_MAX_CHARS)} characters
        </p>

        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="submit" disabled={empty}>
            {action}
          </Button>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-5 border-t border-line pt-1.5 min-[520px]:col-span-2">
        <button
          type="button"
          onClick={() => {
            onSwap();
            setSaid(`${second.title} now plays first.`);
          }}
          className={textControl}
        >
          Swap the order
        </button>
        {extra}
      </div>

      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </form>
  );
}

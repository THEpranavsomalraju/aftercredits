"use client";

import Link from "next/link";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { BillPair } from "@/components/double-bill-pair";
import { Textarea } from "@/components/field";
import { FilmPicker, focusStep, nameOf } from "@/components/film-picker";
import { Poster } from "@/components/poster";
import { DOUBLE_BILL_LINE_MAX_CHARS, DOUBLE_BILLS_MAX } from "@/lib/config";
import { hasEveryBill, pairProblem, tidyLine, toPairedFilm, type DoubleBill, type PairedFilm } from "@/lib/double-bills/model";
import { useDoubleBills } from "@/lib/double-bills/use-double-bills";
import { formatCount } from "@/lib/format";
import type { FilmToSave } from "@/lib/saved/model";

const textControl =
  "min-h-11 cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 " +
  "transition-colors duration-150 ease-out hover:text-ink sm:min-h-9";

type ProgrammeWindowProps = {
  open: boolean;
  onClose: () => void;
  /** A film already in place as the one that plays first, when the window is opened from that film's page. */
  startWith?: PairedFilm;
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
  // A film keeps its director when the search names one. The profile asks for the rest once the bill is on show.
  const [first, setFirst] = useState<PairedFilm | null>(startWith ?? null);
  const [second, setSecond] = useState<PairedFilm | null>(null);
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
            You’ve programmed all {formatCount(DOUBLE_BILLS_MAX)}. Delete one to make room.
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
        <FilmPicker key="first" label="Search for the film that plays first" intro="Plays first" onPick={(film, found) => setFirst(toPairedFilm(film, found.director))} />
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
          <FilmPicker
            key="second"
            label={`Search for the film to pair with ${first.title}`}
            intro="Plays second"
            // A film cannot play with itself, and a pair is only kept once.
            whyNot={(film) => {
              const problem = pairProblem(bills, first, film);
              if (problem === "same film") return "already picked";
              if (problem === "already paired") return "already paired with it";
              return null;
            }}
            onPick={(film, found) => setSecond(toPairedFilm(film, found.director))}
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
              Change second film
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
            Delete double bill
          </button>
        }
      />
    </Dialog>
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
          What links them?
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
          placeholder="Same director, same summer."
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

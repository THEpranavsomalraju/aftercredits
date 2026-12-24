"use client";

import { ArrowDownIcon, ArrowUpIcon, DotsSixVerticalIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import { useEffect, useRef, useState } from "react";
import { DoubleBillLayout, type BillFilmShown } from "@/components/double-bill";
import { EditBillWindow, ProgrammeWindow } from "@/components/double-bill-window";
import { quietAction, quietLink, SectionHead, sectionClass } from "@/components/profile-parts";
import { DOUBLE_BILLS_MAX, DOUBLE_BILLS_SHOWN, DOUBLE_BILLS_SHOWN_PHONE } from "@/lib/config";
import { runtimePending } from "@/lib/double-bills/details";
import { hasEveryBill, type DoubleBill, type PairedFilm } from "@/lib/double-bills/model";
import { useBillDetails } from "@/lib/double-bills/use-bill-details";
import { useDoubleBills } from "@/lib/double-bills/use-double-bills";
import { formatCount } from "@/lib/format";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { isSameFilm } from "@/lib/saved/model";
import { useDragOrder } from "@/lib/use-drag-order";

/** The controls on a bill that focus can be sent to. */
type BillControl = "edit" | "delete" | "earlier" | "later";

const textControl = quietLink;
const arrowControl =
  "grid size-11 cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out " +
  "hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-30 sm:size-9";

/** "The Long Quiet and Paper Harbor": how a bill is named to a screen reader. */
function nameOf(bill: DoubleBill): string {
  return `${bill.first.title} and ${bill.second.title}`;
}

/** The two running times added up, in minutes, or 0 when either is not known. */
function minutesOf(bill: DoubleBill): number {
  return bill.first.runtime && bill.second.runtime ? bill.first.runtime + bill.second.runtime : 0;
}

/**
 * The person's double bills, on their profile: pairs of films they would show together, each with one line on
 * why, laid out as the Films page lays out its double bill of the day (components/double-bill.tsx). The first
 * few show, and the rest open with "Show all". Each has "Edit" and "Delete", which asks once. A bill can be moved
 * with its "Move earlier" and "Move later" buttons, or dragged by its handle with a mouse or a finger. Every
 * change is read out to a screen reader.
 *
 * A film found by search comes with no director and no running time. Both are asked for once, for the bills on
 * show, and then kept with the bill (lib/double-bills/use-bill-details.ts). Until then a director is named when
 * the film is in the catalogue or in the person's own log.
 */
export function DoubleBillsSection({ around }: { around: LogSurroundings }) {
  const { bills, ready, move, moveBy, remove, fillDetails } = useDoubleBills();
  const { logs, catalogue } = useLogsAround(around);
  // The bill "Delete" was pressed on, while it asks whether to.
  const [asking, setAsking] = useState<string | null>(null);

  function shownFilm(film: PairedFilm): BillFilmShown {
    const director = film.director || catalogue.find(film)?.director || logs.find((log) => isSameFilm(log.film, film))?.film.director;
    return {
      id: film.filmId,
      title: film.title,
      year: film.year,
      poster: film.poster,
      accent: film.accent,
      ...(director && { director }),
      ...(film.inCatalogue && { href: `/films/${film.filmId}` as Route }),
    };
  }

  const count = bills.length;
  const full = hasEveryBill(bills);

  const [programming, setProgramming] = useState(false);
  // Counts how many times each window has been opened. Each opening starts fresh.
  const [programmeOpening, setProgrammeOpening] = useState(0);
  const [editing, setEditing] = useState<DoubleBill | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editOpening, setEditOpening] = useState(0);
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");
  // A profile shows the first few bills. The rest wait behind "Show all".
  const [askedForAll, setAskedForAll] = useState(false);
  // A bill that must be on show whatever was asked: one just added, or one just moved past the first few.
  const [mustShow, setMustShow] = useState<string | null>(null);
  // A phone shows the fewest, so a bill past that many is what opens the rest.
  const showingAll = askedForAll || bills.findIndex((bill) => bill.id === mustShow) >= DOUBLE_BILLS_SHOWN_PHONE;
  const shown = showingAll ? bills : bills.slice(0, DOUBLE_BILLS_SHOWN);
  useBillDetails(shown, fillDetails);

  const sectionRef = useRef<HTMLElement>(null);
  // The control to put focus on once the bills have been drawn again, after a move or a removal.
  const focusNext = useRef<{ billId: string; control: BillControl } | "programme" | null>(null);

  // A moved bill is drawn in a new place, and a removed bill is gone, so focus is put back by hand.
  useEffect(() => {
    const next = focusNext.current;
    const section = sectionRef.current;
    if (!next || !section) return;
    focusNext.current = null;
    if (next === "programme") return section.querySelector<HTMLElement>("[data-programme]")?.focus();
    const bill = [...section.querySelectorAll<HTMLElement>("[data-bill]")].find((one) => one.dataset.bill === next.billId);
    bill?.querySelector<HTMLElement>(`[data-control="${next.control}"]`)?.focus();
  });

  function openProgramme() {
    setProgrammeOpening(programmeOpening + 1);
    setProgramming(true);
  }

  function announceMove(bill: DoubleBill, position: number) {
    setSaid(`${nameOf(bill)} moved to position ${formatCount(position + 1)} of ${formatCount(count)}.`);
  }

  /** Moves a bill one place with its button, and keeps focus on a button of the same bill. */
  function step(bill: DoubleBill, from: number, places: -1 | 1) {
    const to = from + places;
    moveBy(bill.id, places);
    announceMove(bill, to);
    // A bill moved past the last one shown would vanish from under the keyboard, so the rest are shown.
    setMustShow(bill.id);
    // At either end the button just pressed turns off, so focus goes to the other one.
    const control = to === 0 ? "later" : to === count - 1 ? "earlier" : places === -1 ? "earlier" : "later";
    focusNext.current = { billId: bill.id, control };
  }

  const { drag, handleProps } = useDragOrder(sectionRef, "data-bill", "rows", (from, to) => {
    const bill = shown[from];
    if (!bill) return;
    move(bill.id, to);
    announceMove(bill, to);
  });
  const dragging = drag !== null;

  return (
    <section ref={sectionRef} id="double-bills" aria-labelledby="double-bills-heading" className={`${sectionClass} scroll-mt-20`}>
      <SectionHead id="double-bills-heading" title="Double bills" note={ready && count > 1 ? formatCount(count) : undefined}>
        {/* The bills live in the browser, so the server and the first moment in the browser draw only the heading. */}
        {ready && (
          <button type="button" data-programme disabled={full} onClick={openProgramme} className={quietAction}>
            Programme a double bill
          </button>
        )}
      </SectionHead>

      {ready && count === 0 && <p className="max-w-[52ch] text-soft">Two films you’d show together, and a line on what links them.</p>}

      {ready && count > 0 && (
        <ul id="double-bills-list" className={`border-t border-line ${dragging ? "select-none" : ""}`}>
          {shown.map((bill, at) => {
            const carried = drag?.from === at;
            const landsHere = drag !== null && drag.to === at && drag.to !== drag.from;
            return (
              <li
                key={bill.id}
                data-bill={bill.id}
                aria-label={nameOf(bill)}
                className={`relative border-b border-line py-[22px] sm:py-[26px] ${
                  // A phone shows fewer until the rest are asked for.
                  !showingAll && at >= DOUBLE_BILLS_SHOWN_PHONE ? "max-sm:hidden" : ""
                } ${carried ? "z-10 bg-raised outline-8 outline-raised" : ""} ${
                  // The place a carried bill would take is marked with a line around it.
                  landsHere ? "outline-2 outline-offset-4 outline-ink" : ""
                }`}
              >
                {/* The same layout as the double bill of the day on the Films page. The line is the person's own words, drawn as text. */}
                <DoubleBillLayout films={[shownFilm(bill.first), shownFilm(bill.second)]} line={bill.line} minutes={minutesOf(bill)} minutesPending={runtimePending(bill)} align="top">
                  <div className="mt-2 flex flex-wrap items-center gap-x-4">
                    <button
                      type="button"
                      data-control="edit"
                      aria-label={`Edit the double bill of ${nameOf(bill)}`}
                      onClick={() => {
                        setEditing(bill);
                        setEditOpening(editOpening + 1);
                        setEditOpen(true);
                      }}
                      className={textControl}
                    >
                      Edit
                    </button>
                    {asking === bill.id ? (
                      <>
                        <span role="status" className="text-sm text-soft">
                          Delete it?
                        </span>
                        <button
                          type="button"
                          data-control="delete"
                          aria-label={`Delete the double bill of ${nameOf(bill)}`}
                          onClick={() => {
                            setAsking(null);
                            remove(bill.id);
                            setSaid(`${nameOf(bill)} deleted from your double bills.`);
                            focusNext.current = "programme";
                          }}
                          className={textControl}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          data-control="keep"
                          onClick={() => {
                            setAsking(null);
                            focusNext.current = { billId: bill.id, control: "delete" };
                          }}
                          className={textControl}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-control="delete"
                        aria-label={`Delete the double bill of ${nameOf(bill)}`}
                        onClick={() => {
                          setAsking(bill.id);
                          focusNext.current = { billId: bill.id, control: "delete" };
                        }}
                        className={textControl}
                      >
                        Delete
                      </button>
                    )}
                    {count > 1 && (
                      <div className="ml-auto flex items-center">
                        {/* Only a pointer uses the handle. The keyboard and screen readers have the two move buttons. */}
                        <span
                          aria-hidden="true"
                          title="Drag to reorder"
                          {...handleProps(at)}
                          // touch-none keeps a finger on the handle from scrolling the page instead.
                          className={`grid size-11 shrink-0 touch-none place-items-center text-soft select-none [-webkit-touch-callout:none] hover:text-ink sm:size-9 ${
                            carried ? "cursor-grabbing text-ink" : "cursor-grab"
                          }`}
                        >
                          <DotsSixVerticalIcon weight="bold" className="size-5" />
                        </span>
                        <button
                          type="button"
                          data-control="earlier"
                          aria-label={`Move ${nameOf(bill)} earlier`}
                          title="Move earlier"
                          disabled={at === 0}
                          onClick={() => step(bill, at, -1)}
                          className={arrowControl}
                        >
                          <ArrowUpIcon aria-hidden="true" weight="bold" className="size-4" />
                        </button>
                        <button
                          type="button"
                          data-control="later"
                          aria-label={`Move ${nameOf(bill)} later`}
                          title="Move later"
                          disabled={at === count - 1}
                          onClick={() => step(bill, at, 1)}
                          className={arrowControl}
                        >
                          <ArrowDownIcon aria-hidden="true" weight="bold" className="size-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </DoubleBillLayout>
              </li>
            );
          })}
        </ul>
      )}

      {ready && count > DOUBLE_BILLS_SHOWN_PHONE && (
        <button
          type="button"
          aria-expanded={showingAll}
          aria-controls="double-bills-list"
          onClick={() => {
            setAskedForAll(!showingAll);
            setMustShow(null);
          }}
          // A wide screen shows more to begin with, so it needs the button only past that many.
          className={`${quietLink} mt-4 ${count > DOUBLE_BILLS_SHOWN ? "" : "sm:hidden"}`}
        >
          {showingAll ? "Show fewer" : `Show all ${formatCount(count)}`}
        </button>
      )}

      {ready && full && (
        <p className="mt-3 max-w-[52ch] text-sm text-soft">
          That’s all {formatCount(DOUBLE_BILLS_MAX)}. Delete one to programme another.
        </p>
      )}

      <p aria-live="polite" className="sr-only">
        {said}
      </p>

      {programmeOpening > 0 && (
        <ProgrammeWindow
          // The two windows are drawn side by side, so their keys must differ.
          key={`programme-${programmeOpening}`}
          open={programming}
          onClose={() => setProgramming(false)}
          onAdded={(billId, first, second) => {
            setSaid(`${first.title} and ${second.title} added to your double bills.`);
            // The new bill is last, which can be far from the button, so focus goes to it.
            // When it is past the first few, the rest open so it is there to go to.
            setMustShow(billId);
            focusNext.current = { billId, control: "edit" };
          }}
        />
      )}

      {editing && (
        <EditBillWindow
          key={`edit-${editOpening}`}
          open={editOpen}
          bill={editing}
          onClose={() => setEditOpen(false)}
          onSaved={(bill) => {
            setSaid(`${nameOf(bill)} saved.`);
            focusNext.current = { billId: bill.id, control: "edit" };
          }}
          onRemoved={(bill) => {
            setSaid(`${nameOf(bill)} deleted from your double bills.`);
            // Its own Edit button is gone, so focus goes to the button that programmes the next one.
            focusNext.current = "programme";
          }}
        />
      )}
    </section>
  );
}


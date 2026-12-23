"use client";

import { ArrowDownIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, DotsSixVerticalIcon } from "@phosphor-icons/react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/button";
import { BillPair } from "@/components/double-bill-pair";
import { EditBillWindow, ProgrammeWindow } from "@/components/double-bill-window";
import { DOUBLE_BILLS_MAX, DOUBLE_BILLS_SHOWN } from "@/lib/config";
import { hasEveryBill, nearestPlace, type DoubleBill, type Point } from "@/lib/double-bills/model";
import { useDoubleBills } from "@/lib/double-bills/use-double-bills";
import { formatCount } from "@/lib/format";
import { pageScale } from "@/lib/page-scale";
import type { FilmToSave } from "@/lib/saved/model";

/** While a bill is dragged this close to the top or bottom of the window, in pixels, the page scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far the page scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;

/** The controls on a bill that focus can be sent to. */
type BillControl = "edit" | "earlier" | "later";

/** A bill being dragged. Positions count from 0. `dx` and `dy` are how far it has been carried, in pixels. */
type Drag = { billId: string; from: number; to: number; dx: number; dy: number };

/** Where a drag began. Places are measured from the top left of the page, so they still hold after scrolling. */
type DragStart = {
  billId: string;
  from: number;
  /** Where the pointer was. */
  pointer: Point;
  /** The middle of every bill, in order, before anything moved. */
  middles: Point[];
  /** The pointer's latest place in the window, for scrolling. */
  client: Point;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
};

const textControl =
  "min-h-11 cursor-pointer rounded-xs text-sm text-soft underline decoration-line underline-offset-4 " +
  "transition-colors duration-150 ease-out hover:text-ink sm:min-h-9";
const arrowControl =
  "grid size-11 cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out " +
  "hover:bg-raised hover:text-ink disabled:pointer-events-none disabled:opacity-30 sm:size-9";

/** "The Long Quiet and Paper Harbor": how a bill is named to a screen reader. */
function nameOf(bill: DoubleBill): string {
  return `${bill.first.title} and ${bill.second.title}`;
}

/**
 * The person's double bills, on their profile: pairs of films they would show
 * together, each with one line on why. A bill can be moved with its "Move
 * earlier" and "Move later" buttons, or dragged by its handle with a mouse or a
 * finger. Every change is read out to a screen reader.
 */
export function DoubleBillsSection() {
  const { bills, ready, move, moveBy } = useDoubleBills();
  const count = bills.length;
  const full = hasEveryBill(bills);
  // The profile shows the first few until the person asks for the rest.
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? bills : bills.slice(0, DOUBLE_BILLS_SHOWN);

  const [programming, setProgramming] = useState(false);
  // Counts how many times each window has been opened. Each opening starts fresh.
  const [programmeOpening, setProgrammeOpening] = useState(0);
  const [editing, setEditing] = useState<DoubleBill | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editOpening, setEditOpening] = useState(0);
  // What just happened, read out to a screen reader.
  const [said, setSaid] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);

  const sectionRef = useRef<HTMLElement>(null);
  const dragStart = useRef<DragStart | null>(null);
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
    // Moved past the last one shown, it would be out of sight, so the rest open up with it.
    if (to >= DOUBLE_BILLS_SHOWN) setShowAll(true);
    announceMove(bill, to);
    // At either end the button just pressed turns off, so focus goes to the other one.
    const control = to === 0 ? "later" : to === count - 1 ? "earlier" : places === -1 ? "earlier" : "later";
    focusNext.current = { billId: bill.id, control };
  }

  /** The dragged bill's place and offset when the pointer is at `client`, a place in the window. */
  function dragAt(start: DragStart, client: Point): Drag {
    const dx = client.x + window.scrollX - start.pointer.x;
    const dy = client.y + window.scrollY - start.pointer.y;
    const middle = start.middles[start.from];
    const to = nearestPlace(start.middles, { x: middle.x + dx, y: middle.y + dy });
    return { billId: start.billId, from: start.from, to, dx, dy };
  }

  /** Runs on every frame of a drag. Scrolls the page while the pointer is held near its top or bottom. */
  function scrollNearEdge() {
    const start = dragStart.current;
    if (!start) return;
    const before = window.scrollY;
    if (start.client.y < SCROLL_EDGE_PX) window.scrollBy({ top: -SCROLL_STEP_PX, behavior: "instant" });
    if (start.client.y > window.innerHeight - SCROLL_EDGE_PX) window.scrollBy({ top: SCROLL_STEP_PX, behavior: "instant" });
    // The pointer did not move, but the bills under it did.
    if (window.scrollY !== before) setDrag(dragAt(start, start.client));
    start.frame = requestAnimationFrame(scrollNearEdge);
  }

  function startDrag(event: PointerEvent<HTMLElement>, bill: DoubleBill, from: number) {
    // Only the main mouse button, a finger or a pen starts a drag, and only one at a time.
    const section = sectionRef.current;
    if (event.button !== 0 || dragStart.current || !section) return;
    // Keeps the mouse from selecting text on the way.
    event.preventDefault();
    // Every later move and the release now come to the handle, wherever the pointer goes.
    event.currentTarget.setPointerCapture(event.pointerId);

    const middles = [...section.querySelectorAll<HTMLElement>("[data-bill]")].map((one) => {
      const box = one.getBoundingClientRect();
      return { x: box.left + window.scrollX + box.width / 2, y: box.top + window.scrollY + box.height / 2 };
    });
    dragStart.current = {
      billId: bill.id,
      from,
      pointer: { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY },
      middles,
      client: { x: event.clientX, y: event.clientY },
      frame: requestAnimationFrame(scrollNearEdge),
    };
    setDrag({ billId: bill.id, from, to: from, dx: 0, dy: 0 });
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const start = dragStart.current;
    if (!start) return;
    start.client = { x: event.clientX, y: event.clientY };
    setDrag(dragAt(start, start.client));
  }

  /** Ends a drag. The bill is only moved when `drop` is given: letting go drops it there, anything else puts it back. */
  function endDrag(drop?: Point) {
    const start = dragStart.current;
    if (!start) return;
    cancelAnimationFrame(start.frame);
    dragStart.current = null;
    setDrag(null);

    const bill = bills[start.from];
    const to = drop ? dragAt(start, drop).to : start.from;
    if (!bill || to === start.from) return;
    move(bill.id, to);
    announceMove(bill, to);
  }

  // While a bill is being dragged, the Escape key puts it back.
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

  return (
    <section ref={sectionRef} id="double-bills" aria-labelledby="double-bills-heading" className="mt-10 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="double-bills-heading" className="text-xl leading-tight font-semibold">
            Double bills
          </h2>
          {ready && count > 0 && (
            <p className="text-sm text-soft tabular-nums">
              {formatCount(count)} of {formatCount(DOUBLE_BILLS_MAX)}
            </p>
          )}
        </div>
        {/* The bills live in the browser, so the server and the first moment in the browser draw only the heading. */}
        {ready && count > 0 && (
          <Button variant="quiet" data-programme disabled={full} onClick={openProgramme}>
            Programme a double bill
          </Button>
        )}
      </div>

      {ready && count === 0 && (
        <>
          <p className="mt-2 max-w-[52ch] text-soft">
            A double bill is two films you would show together, with a line on why. It can be as plain as “same director”.
          </p>
          <Button variant="quiet" data-programme onClick={openProgramme} className="mt-4">
            Programme a double bill
          </Button>
        </>
      )}

      {ready && count > 0 && (
        <ul
          id="double-bills-list"
          className={`mt-4 grid gap-x-10 gap-y-8 min-[640px]:grid-cols-2 min-[980px]:grid-cols-3 ${dragging ? "select-none" : ""}`}
        >
          {shown.map((bill, at) => {
            const carried = drag?.billId === bill.id;
            const landsHere = drag !== null && drag.to === at && drag.to !== drag.from;
            return (
              <li
                key={bill.id}
                data-bill={bill.id}
                aria-label={nameOf(bill)}
                className={`relative rounded-button sm:max-w-[280px] ${carried ? "z-10 bg-raised outline-8 outline-raised" : ""} ${
                  // The place a carried bill would take is marked with a line around it.
                  landsHere ? "outline-2 outline-offset-8 outline-ink" : ""
                }`}
                // The bill is drawn in the page's own pixels, which a big screen enlarges.
                style={carried ? { transform: `translate(${drag.dx / pageScale()}px, ${drag.dy / pageScale()}px)` } : undefined}
              >
                {/* On a phone the names sit beside the pair. From a tablet up they sit under it. */}
                <div className="grid grid-cols-[136px_minmax(0,1fr)] items-start gap-x-4 sm:block">
                  <BillPair first={bill.first} second={bill.second} sizes="(min-width: 640px) 140px, 68px" />
                  <div className="sm:mt-2.5">
                    <FilmName film={bill.first} />
                    <FilmName film={bill.second} />
                  </div>
                </div>
                {/* The person's own words, always drawn as text. */}
                <p className="mt-2.5 font-read text-[17px] leading-snug text-pretty [overflow-wrap:anywhere]">{bill.line}</p>

                <div className="mt-1 flex items-center gap-x-1">
                  {/* Only a pointer uses the handle. The keyboard and screen readers have the two move buttons. */}
                  <span
                    aria-hidden="true"
                    title="Drag to reorder"
                    onPointerDown={(event) => startDrag(event, bill, at)}
                    onPointerMove={moveDrag}
                    onPointerUp={(event) => endDrag({ x: event.clientX, y: event.clientY })}
                    onPointerCancel={() => endDrag()}
                    // touch-none keeps a finger on the handle from scrolling the page instead.
                    className={`-ml-2 grid size-11 shrink-0 touch-none place-items-center text-soft select-none [-webkit-touch-callout:none] hover:text-ink sm:size-9 ${
                      carried ? "cursor-grabbing text-ink" : "cursor-grab"
                    } ${count === 1 ? "hidden" : ""}`}
                  >
                    <DotsSixVerticalIcon weight="bold" className="size-5" />
                  </span>
                  <button
                    type="button"
                    data-control="edit"
                    aria-label={`Edit the double bill of ${nameOf(bill)}`}
                    onClick={() => {
                      setEditing(bill);
                      setEditOpening(editOpening + 1);
                      setEditOpen(true);
                    }}
                    className={`${textControl} mr-auto`}
                  >
                    Edit
                  </button>
                  {count > 1 && (
                    <>
                      <button
                        type="button"
                        data-control="earlier"
                        aria-label={`Move ${nameOf(bill)} earlier`}
                        title="Move earlier"
                        disabled={at === 0}
                        onClick={() => step(bill, at, -1)}
                        className={arrowControl}
                      >
                        {/* On a phone the bills run down the page, so the arrows point up and down. */}
                        <ArrowUpIcon aria-hidden="true" weight="bold" className="size-4 sm:hidden" />
                        <ArrowLeftIcon aria-hidden="true" weight="bold" className="size-4 max-sm:hidden" />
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
                        <ArrowDownIcon aria-hidden="true" weight="bold" className="size-4 sm:hidden" />
                        <ArrowRightIcon aria-hidden="true" weight="bold" className="size-4 max-sm:hidden" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {ready && count > DOUBLE_BILLS_SHOWN && (
        <Button
          variant="quiet"
          aria-expanded={showAll}
          aria-controls="double-bills-list"
          onClick={() => setShowAll(!showAll)}
          className="mt-6"
        >
          {showAll ? `Show the first ${formatCount(DOUBLE_BILLS_SHOWN)}` : `Show all ${formatCount(count)}`}
        </Button>
      )}

      {ready && full && (
        <p className="mt-4 max-w-[52ch] text-sm text-soft">
          That is every double bill a profile holds. Remove one to programme another.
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
            // The new bill is last, which can be far from the button, so focus goes to it. It may be past the ones shown.
            if (count >= DOUBLE_BILLS_SHOWN) setShowAll(true);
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
            setSaid(`${nameOf(bill)} removed from your double bills.`);
            // Its own Edit button is gone, so focus goes to the button that programmes the next one.
            focusNext.current = "programme";
          }}
        />
      )}
    </section>
  );
}

/** One film's title and year. The title opens the film when it has a page here. */
function FilmName({ film }: { film: FilmToSave }) {
  return (
    <p className="leading-snug [overflow-wrap:anywhere]">
      {film.inCatalogue ? (
        <Link href={`/films/${film.filmId}` as Route} className="rounded-xs font-semibold hover:underline">
          {film.title}
        </Link>
      ) : (
        <span className="font-semibold">{film.title}</span>
      )}
      {film.year !== undefined && <span className="text-sm text-soft tabular-nums"> {film.year}</span>}
    </p>
  );
}

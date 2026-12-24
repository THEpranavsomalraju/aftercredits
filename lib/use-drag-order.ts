"use client";

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Point } from "@/lib/double-bills/model";
import { DRAG_STEADY_SHARE, edgeScroll, placesWhileCarried, steadyGridPlace, steadyRowPlace } from "@/lib/drag-order";
import { pageScale } from "@/lib/page-scale";

/** While something is dragged this close to the top or bottom of what scrolls, in pixels, it scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far it scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;
/** How the other items move over to make room, and how a dropped item settles into its place. */
const MAKE_ROOM = "transform 160ms cubic-bezier(0.2, 0, 0, 1)";

/** Something being dragged. Positions count from 0. `to` is the place it would take if let go now. */
export type Drag = { from: number; to: number };

/**
 * How the items are laid out, which decides how a carried item moves and where it lands.
 * "grid": the items sit in rows that wrap, or side by side, and are all one size. The item goes
 * wherever the pointer goes and takes the place whose middle it is closest to, and the others
 * move over to make room for it as it goes.
 * "rows": the items are full-width rows in one column. The item only moves up and down,
 * never leaves the list, and lands below every row whose middle it has passed. The others stay
 * where they are: mark the place it would land with `drag`.
 */
export type DragLayout = "grid" | "rows";

/**
 * Where a drag began. Every place is measured from the top left of `within`, not of the page or the
 * window: the items may sit in a column that stays put while the page scrolls, or that scrolls by
 * itself, and then only what holds them says where they are now.
 */
type DragStart = {
  from: number;
  /** The place the item would take now. Kept here as well as in state, so a pointer move can read it at once. */
  to: number;
  /** The items, in their order when the drag began. */
  items: HTMLElement[];
  /** Where the pointer was, in the window. */
  pointer: Point;
  /** Where the top left of `within` was, in the window. */
  origin: Point;
  /** The middle of every item, in order, before anything moved. */
  middles: Point[];
  /** The top and bottom of the carried item, and the height of everything it is held within. */
  item: { top: number; bottom: number };
  holderHeight: number;
  /** The pointer's latest place in the window, for scrolling. */
  client: Point;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
  /** Everything that could scroll the items, nearest first. The page itself is last. */
  scrollers: Scroller[];
};

const wantsLessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Something that scrolls the items, and the furthest down it went before the drag. A carried item
 * hanging past the end would let it scroll further, into nothing, and it would spring back on the drop.
 */
type Scroller = { element: Element; furthest: number };

/** The parts of the page around `element` that scroll up and down, nearest first, then the page itself. */
function scrollersOf(element: HTMLElement): Scroller[] {
  const page = document.scrollingElement ?? document.documentElement;
  const found: Element[] = [];
  for (let parent = element.parentElement; parent && parent !== page && parent !== document.body; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) found.push(parent);
  }
  return [...found, page].map((one) => ({ element: one, furthest: one.scrollHeight - one.clientHeight }));
}

/**
 * Dragging items into a new order, with a mouse, a finger or a pen. Favourites, double
 * bills and the films of a list all use it. The keyboard does not: give every item
 * buttons that move it one place as well.
 *
 * `within` holds the items, and each item is marked with the attribute `itemMark`
 * ("data-favourite"). `onDrop` is called once, when an item is let go in a new place:
 * nothing is saved on the way. Put `handleProps(position)` on the part of an item a person takes hold of.
 *
 * Every place is worked out from where the items were when the drag began, so nothing that
 * moves during the drag can change where an item lands, and a place is only given up once the
 * item is clearly nearer another (lib/drag-order.ts).
 */
export function useDragOrder(
  within: RefObject<HTMLElement | null>,
  itemMark: string,
  layout: DragLayout,
  onDrop: (from: number, to: number) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = useRef<DragStart | null>(null);
  // The items of a drag that has just ended, still drawn where the drag left them. They are put back
  // once React has drawn the new order, in the same frame, so nothing is seen to jump.
  const ended = useRef<{ items: HTMLElement[]; carried: HTMLElement; letGo: DOMRect } | null>(null);

  useLayoutEffect(() => {
    const last = ended.current;
    if (!last) return;
    ended.current = null;
    // The carried item is brought to its place from where it was let go.
    const { carried, letGo: before } = last;
    for (const item of last.items) {
      item.style.transition = "";
      item.style.transform = "";
    }
    const after = carried.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (wantsLessMotion() || (dx === 0 && dy === 0)) return;

    const scale = pageScale();
    carried.style.zIndex = "10";
    carried.style.transform = `translate(${dx / scale}px, ${dy / scale}px)`;
    // Reading a size makes the browser draw the item there first, so it moves from there.
    void carried.offsetWidth;
    carried.style.transition = MAKE_ROOM;
    carried.style.transform = "";
    const settled = (event: Event) => {
      // A poster's own parts have movements of their own, which end here too.
      if (event.target !== carried) return;
      carried.removeEventListener("transitionend", settled);
      carried.removeEventListener("transitioncancel", settled);
      // A new drag may have begun meanwhile. It has already put every item back.
      if (start.current) return;
      carried.style.transition = "";
      carried.style.zIndex = "";
    };
    carried.addEventListener("transitionend", settled);
    carried.addEventListener("transitioncancel", settled);
  });

  /** How far the item has been carried, in screen pixels, and the place it would land. */
  function reach(began: DragStart, client: Point): { dx: number; dy: number; to: number } {
    // The items may have moved under a pointer that kept still: the page or their column scrolled.
    const holder = within.current?.getBoundingClientRect();
    const dx = client.x - began.pointer.x - (holder ? holder.left - began.origin.x : 0);
    const dy = client.y - began.pointer.y - (holder ? holder.top - began.origin.y : 0);
    const middle = began.middles[began.from];
    if (layout === "grid") return { dx, dy, to: steadyGridPlace(began.middles, { x: middle.x + dx, y: middle.y + dy }, began.to) };

    // A row follows the pointer up and down, but never leaves the list.
    const highest = -began.item.top;
    const lowest = began.holderHeight - began.item.bottom;
    const held = Math.max(highest, Math.min(dy, lowest));
    const others = began.middles.filter((_, at) => at !== began.from).map((other) => other.y);
    const slack = ((began.item.bottom - began.item.top) * DRAG_STEADY_SHARE) / 2;
    return { dx: 0, dy: held, to: steadyRowPlace(others, middle.y + held, began.to, slack) };
  }

  /** In a grid, moves every other item to the place it has while the carried one would land at `to`. */
  function makeRoom(began: DragStart, to: number, scale: number) {
    if (layout !== "grid") return;
    placesWhileCarried(began.items.length, began.from, to).forEach((place, at) => {
      if (at === began.from) return;
      const dx = (began.middles[place].x - began.middles[at].x) / scale;
      const dy = (began.middles[place].y - began.middles[at].y) / scale;
      began.items[at].style.transform = dx === 0 && dy === 0 ? "" : `translate(${dx}px, ${dy}px)`;
    });
  }

  function follow(began: DragStart, client: Point) {
    const { dx, dy, to } = reach(began, client);
    // The item is drawn in the page's own pixels, which a big screen enlarges.
    const scale = pageScale();
    began.items[began.from].style.transform = `translate(${dx / scale}px, ${dy / scale}px)`;
    if (to === began.to) return;
    began.to = to;
    makeRoom(began, to, scale);
    setDrag({ from: began.from, to });
  }

  /**
   * Runs on every frame of a drag. While the pointer is held near the top or bottom of what scrolls
   * the items, it scrolls that, as long as there are more items to show that way.
   */
  function scrollNearEdge() {
    const began = start.current;
    const holder = within.current;
    if (!began || !holder) return;
    const items = holder.getBoundingClientRect();
    for (const { element, furthest } of began.scrollers) {
      const box = element === began.scrollers.at(-1)?.element ? { top: 0, bottom: window.innerHeight } : element.getBoundingClientRect();
      const view = { top: Math.max(0, box.top), bottom: Math.min(window.innerHeight, box.bottom) };
      const by = edgeScroll(began.client.y, view, items, SCROLL_EDGE_PX, SCROLL_STEP_PX);
      const to = Math.max(0, Math.min(element.scrollTop + by, furthest));
      // At its end it does not move, and the next one out is tried.
      if (by === 0 || to === element.scrollTop) continue;
      element.scrollTop = to;
      // The pointer did not move, but the items under it did.
      follow(began, began.client);
      break;
    }
    began.frame = requestAnimationFrame(scrollNearEdge);
  }

  /** Stops the drag. The items go to where the page draws them once it has been drawn again. */
  function stop() {
    const began = start.current;
    if (!began) return;
    cancelAnimationFrame(began.frame);
    start.current = null;
    const carried = began.items[began.from];
    ended.current = { items: began.items, carried, letGo: carried.getBoundingClientRect() };
    setDrag(null);
  }

  function begin(event: PointerEvent<HTMLElement>, from: number) {
    // Only the main mouse button, a finger or a pen starts a drag, and only one at a time.
    const holder = within.current;
    const items = holder ? [...holder.querySelectorAll<HTMLElement>(`[${itemMark}]`)] : [];
    const item = items[from];
    if (event.button !== 0 || start.current || !holder || !item) return;
    // Keeps the mouse from selecting text on the way.
    event.preventDefault();
    // Every later move and the release now come to the handle, wherever the pointer goes.
    event.currentTarget.setPointerCapture(event.pointerId);

    // An item still settling from the last drag is measured where it is going, not where it is.
    for (const one of items) {
      one.style.transition = "";
      one.style.transform = "";
      one.style.zIndex = "";
    }
    const holderBox = holder.getBoundingClientRect();
    const middles = items.map((one) => {
      const box = one.getBoundingClientRect();
      return { x: box.left - holderBox.left + box.width / 2, y: box.top - holderBox.top + box.height / 2 };
    });
    const itemBox = item.getBoundingClientRect();
    if (layout === "grid" && !wantsLessMotion()) {
      for (const one of items) if (one !== item) one.style.transition = MAKE_ROOM;
    }
    start.current = {
      from,
      to: from,
      items,
      origin: { x: holderBox.left, y: holderBox.top },
      item: { top: itemBox.top - holderBox.top, bottom: itemBox.bottom - holderBox.top },
      holderHeight: holderBox.height,
      pointer: { x: event.clientX, y: event.clientY },
      middles,
      client: { x: event.clientX, y: event.clientY },
      frame: requestAnimationFrame(scrollNearEdge),
      scrollers: scrollersOf(holder),
    };
    setDrag({ from, to: from });
  }

  function move(event: PointerEvent<HTMLElement>) {
    const began = start.current;
    if (!began) return;
    began.client = { x: event.clientX, y: event.clientY };
    follow(began, began.client);
  }

  /** Letting go drops the item where it is. */
  function drop(event: PointerEvent<HTMLElement>) {
    const began = start.current;
    if (!began) return;
    began.client = { x: event.clientX, y: event.clientY };
    follow(began, began.client);
    const { to } = began;
    stop();
    if (to !== began.from) onDrop(began.from, to);
  }

  // While something is being dragged, the Escape key puts it back.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") stop();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  return {
    /** The drag under way, or null. Use it to mark the carried item and, in rows, the place it would take. */
    drag,
    /** What the handle of the item at `position` needs. Also give the handle the class "touch-none". */
    handleProps: (position: number) => ({
      onPointerDown: (event: PointerEvent<HTMLElement>) => begin(event, position),
      onPointerMove: move,
      onPointerUp: drop,
      // The browser took the pointer away, for a scroll or a call. The item goes back.
      onPointerCancel: stop,
    }),
  };
}

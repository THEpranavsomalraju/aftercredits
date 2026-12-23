"use client";

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { nearestPlace, type Point } from "@/lib/double-bills/model";
import { dropPosition } from "@/lib/lists/model";
import { pageScale } from "@/lib/page-scale";

/** While something is dragged this close to the top or bottom of the window, in pixels, the page scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far the page scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;

/** Something being dragged. Positions count from 0. `to` is the place it would take if let go now. */
export type Drag = { from: number; to: number };

/**
 * How the items are laid out, which decides how a carried item moves and where it lands.
 * "grid": the items sit in rows that wrap, or side by side. The item goes wherever the
 * pointer goes, and takes the place whose middle it is closest to.
 * "rows": the items are full-width rows in one column. The item only moves up and down,
 * never leaves the list, and lands below every row whose middle it has passed.
 */
export type DragLayout = "grid" | "rows";

/** Where a drag began. Places are measured from the top left of the page, so they still hold after scrolling. */
type DragStart = {
  from: number;
  /** Where the pointer was. */
  pointer: Point;
  /** The middle of every item, in order, before anything moved. */
  middles: Point[];
  /** The top and bottom of the carried item, and of everything it is held within. */
  item: { top: number; bottom: number };
  holder: { top: number; bottom: number };
  /** The pointer's latest place in the window, for scrolling. */
  client: Point;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
};

/**
 * Dragging items into a new order, with a mouse, a finger or a pen. Favourites, double
 * bills and the films of a list all use it. The keyboard does not: give every item
 * buttons that move it one place as well.
 *
 * `within` holds the items, and each item is marked with the attribute `itemMark`
 * ("data-favourite"). `onDrop` is called once, when an item is let go in a new place.
 * Put `handleProps(position)` on the part of an item a person takes hold of.
 */
export function useDragOrder(
  within: RefObject<HTMLElement | null>,
  itemMark: string,
  layout: DragLayout,
  onDrop: (from: number, to: number) => void,
) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = useRef<DragStart | null>(null);
  // The item being carried, moved by hand on every pointer move so React does not draw the whole row each time.
  const carried = useRef<HTMLElement | null>(null);

  /** How far the item has been carried, in screen pixels, and the place it would land. */
  function reach(began: DragStart, client: Point): { dx: number; dy: number; to: number } {
    const dx = client.x + window.scrollX - began.pointer.x;
    const dy = client.y + window.scrollY - began.pointer.y;
    const middle = began.middles[began.from];
    if (layout === "grid") return { dx, dy, to: nearestPlace(began.middles, { x: middle.x + dx, y: middle.y + dy }) };

    // A row follows the pointer up and down, but never leaves the list.
    const highest = began.holder.top - began.item.top;
    const lowest = began.holder.bottom - began.item.bottom;
    const held = Math.max(highest, Math.min(dy, lowest));
    const others = began.middles.filter((_, at) => at !== began.from).map((other) => other.y);
    return { dx: 0, dy: held, to: dropPosition(others, middle.y + held) };
  }

  function follow(began: DragStart, client: Point) {
    const { dx, dy, to } = reach(began, client);
    // The item is drawn in the page's own pixels, which a big screen enlarges.
    const scale = pageScale();
    if (carried.current) carried.current.style.transform = `translate(${dx / scale}px, ${dy / scale}px)`;
    setDrag((now) => (now && now.to === to ? now : { from: began.from, to }));
  }

  /** Runs on every frame of a drag. Scrolls the page while the pointer is held near its top or bottom. */
  function scrollNearEdge() {
    const began = start.current;
    if (!began) return;
    const before = window.scrollY;
    if (began.client.y < SCROLL_EDGE_PX) window.scrollBy({ top: -SCROLL_STEP_PX, behavior: "instant" });
    if (began.client.y > window.innerHeight - SCROLL_EDGE_PX) window.scrollBy({ top: SCROLL_STEP_PX, behavior: "instant" });
    // The pointer did not move, but the items under it did.
    if (window.scrollY !== before) follow(began, began.client);
    began.frame = requestAnimationFrame(scrollNearEdge);
  }

  /** Stops the drag and puts the carried item back where the page draws it. */
  function stop() {
    if (start.current) cancelAnimationFrame(start.current.frame);
    start.current = null;
    if (carried.current) carried.current.style.transform = "";
    carried.current = null;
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

    const middles = items.map((one) => {
      const box = one.getBoundingClientRect();
      return { x: box.left + window.scrollX + box.width / 2, y: box.top + window.scrollY + box.height / 2 };
    });
    const itemBox = item.getBoundingClientRect();
    const holderBox = holder.getBoundingClientRect();
    carried.current = item;
    start.current = {
      from,
      item: { top: itemBox.top + window.scrollY, bottom: itemBox.bottom + window.scrollY },
      holder: { top: holderBox.top + window.scrollY, bottom: holderBox.bottom + window.scrollY },
      pointer: { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY },
      middles,
      client: { x: event.clientX, y: event.clientY },
      frame: requestAnimationFrame(scrollNearEdge),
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
    const { to } = reach(began, { x: event.clientX, y: event.clientY });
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
    /** The drag under way, or null. Use it to mark the carried item and the place it would take. */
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

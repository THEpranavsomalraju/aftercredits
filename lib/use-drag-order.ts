"use client";

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { nearestPlace, type Point } from "@/lib/double-bills/model";
import { pageScale } from "@/lib/page-scale";

/** While something is dragged this close to the top or bottom of the window, in pixels, the page scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far the page scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;

/** Something being dragged. Positions count from 0. */
export type Drag = { from: number; to: number };

/** Where a drag began. Places are measured from the top left of the page, so they still hold after scrolling. */
type DragStart = {
  from: number;
  /** Where the pointer was. */
  pointer: Point;
  /** The middle of every item, in order, before anything moved. */
  middles: Point[];
  /** The pointer's latest place in the window, for scrolling. */
  client: Point;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
};

/**
 * Dragging the items of a row or a grid into a new order, with a mouse, a finger or a pen.
 * It works the way the double bills on the profile do. The keyboard does not use it:
 * give every item "Move earlier" and "Move later" buttons as well.
 *
 * `within` holds the items, and each item is marked with the attribute `itemMark`
 * ("data-favourite"). `onDrop` is called once, when an item is let go in a new place.
 * Put `handleProps(position)` on the part of an item a person takes hold of.
 */
export function useDragOrder(within: RefObject<HTMLElement | null>, itemMark: string, onDrop: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const start = useRef<DragStart | null>(null);
  // The item being carried, moved by hand on every pointer move so React does not draw the whole row each time.
  const carried = useRef<HTMLElement | null>(null);

  /** How far the item has been carried, in screen pixels, and the place it would land. */
  function reach(began: DragStart, client: Point): { dx: number; dy: number; to: number } {
    const dx = client.x + window.scrollX - began.pointer.x;
    const dy = client.y + window.scrollY - began.pointer.y;
    const middle = began.middles[began.from];
    return { dx, dy, to: nearestPlace(began.middles, { x: middle.x + dx, y: middle.y + dy }) };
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
    if (event.button !== 0 || start.current || !holder) return;
    // Keeps the mouse from selecting text on the way.
    event.preventDefault();
    // Every later move and the release now come to the handle, wherever the pointer goes.
    event.currentTarget.setPointerCapture(event.pointerId);

    const items = [...holder.querySelectorAll<HTMLElement>(`[${itemMark}]`)];
    const middles = items.map((item) => {
      const box = item.getBoundingClientRect();
      return { x: box.left + window.scrollX + box.width / 2, y: box.top + window.scrollY + box.height / 2 };
    });
    carried.current = items[from] ?? null;
    start.current = {
      from,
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

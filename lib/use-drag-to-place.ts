"use client";

import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { nearestPlace, type Point } from "@/lib/double-bills/model";
import { pageScale } from "@/lib/page-scale";

/** While something is dragged this close to the top or bottom of the window, in pixels, the page scrolls. */
const SCROLL_EDGE_PX = 96;
/** How far the page scrolls on each frame while it does. */
const SCROLL_STEP_PX = 10;

/** What is being dragged. Positions count from 0. `dx` and `dy` are how far to draw it from its place, in the page's own pixels. */
export type Drag = { id: string; from: number; to: number; dx: number; dy: number };

/** Where a drag began. Places are measured from the top left of the page, so they still hold after scrolling. */
type DragStart = {
  id: string;
  from: number;
  pointer: Point;
  /** The middle of every item, in order, before anything moved. */
  middles: Point[];
  /** The pointer's latest place in the window, for scrolling. */
  client: Point;
  /** The scrolling loop, so it can be stopped. */
  frame: number;
};

/** The dragged item's place and offset when the pointer is at `client`, a place in the window. */
function dragAt(start: DragStart, client: Point): Drag {
  const dx = client.x + window.scrollX - start.pointer.x;
  const dy = client.y + window.scrollY - start.pointer.y;
  const middle = start.middles[start.from];
  const to = nearestPlace(start.middles, { x: middle.x + dx, y: middle.y + dy });
  // A big screen enlarges the page, and the item is drawn in the page's own pixels.
  const scale = pageScale();
  return { id: start.id, from: start.from, to, dx: dx / scale, dy: dy / scale };
}

/**
 * Dragging things in a grid to a new place, with a mouse or a finger.
 *
 * Every item inside `container` carries `data-place`, in order. The handle of an
 * item calls `start`, `move`, `end` and `cancel` from its pointer events. `onDrop`
 * is called only when the item lands somewhere new. Escape puts it back.
 */
export function useDragToPlace(container: RefObject<HTMLElement | null>, onDrop: (id: string, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const started = useRef<DragStart | null>(null);

  function stop() {
    if (started.current) cancelAnimationFrame(started.current.frame);
    started.current = null;
    setDrag(null);
  }

  /** Runs on every frame of a drag. Scrolls the page while the pointer is held near its top or bottom. */
  function scrollNearEdge() {
    const now = started.current;
    if (!now) return;
    const before = window.scrollY;
    if (now.client.y < SCROLL_EDGE_PX) window.scrollBy({ top: -SCROLL_STEP_PX, behavior: "instant" });
    if (now.client.y > window.innerHeight - SCROLL_EDGE_PX) window.scrollBy({ top: SCROLL_STEP_PX, behavior: "instant" });
    // The pointer did not move, but the items under it did.
    if (window.scrollY !== before) setDrag(dragAt(now, now.client));
    now.frame = requestAnimationFrame(scrollNearEdge);
  }

  function start(event: PointerEvent<HTMLElement>, id: string, from: number) {
    // Only the main mouse button, a finger or a pen starts a drag, and only one at a time.
    if (event.button !== 0 || started.current || !container.current) return;
    // Keeps the mouse from selecting text on the way.
    event.preventDefault();
    // Every later move and the release now come to the handle, wherever the pointer goes.
    event.currentTarget.setPointerCapture(event.pointerId);

    const middles = [...container.current.querySelectorAll<HTMLElement>("[data-place]")].map((one) => {
      const box = one.getBoundingClientRect();
      return { x: box.left + window.scrollX + box.width / 2, y: box.top + window.scrollY + box.height / 2 };
    });
    started.current = {
      id,
      from,
      pointer: { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY },
      middles,
      client: { x: event.clientX, y: event.clientY },
      frame: requestAnimationFrame(scrollNearEdge),
    };
    setDrag({ id, from, to: from, dx: 0, dy: 0 });
  }

  function move(event: PointerEvent<HTMLElement>) {
    const now = started.current;
    if (!now) return;
    now.client = { x: event.clientX, y: event.clientY };
    setDrag(dragAt(now, now.client));
  }

  /** Letting go drops the item where it is. */
  function end(event: PointerEvent<HTMLElement>) {
    const now = started.current;
    if (!now) return;
    const { to } = dragAt(now, { x: event.clientX, y: event.clientY });
    stop();
    if (to !== now.from) onDrop(now.id, to);
  }

  // While something is being dragged, the Escape key puts it back. Leaving the page stops the scrolling.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    function putBack() {
      if (started.current) cancelAnimationFrame(started.current.frame);
      started.current = null;
      setDrag(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") putBack();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (started.current) cancelAnimationFrame(started.current.frame);
      started.current = null;
    };
  }, [dragging]);

  return { drag, start, move, end, cancel: stop };
}

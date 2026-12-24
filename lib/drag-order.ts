import { nearestPlace, type Point } from "@/lib/double-bills/model";
import { dropPosition } from "@/lib/lists/model";

// The sums behind dragging items into a new order (lib/use-drag-order.ts). Everything here is a plain
// function of what it is given. Places count from 0, and every distance is in the same pixels.

/**
 * How much closer a carried item must be to another place than to the one it holds before it takes
 * the other, as a share of the distance between the two. Without it, a pointer resting on the line
 * between two places flips the order back and forth with every small movement of the hand.
 */
export const DRAG_STEADY_SHARE = 0.15;

/**
 * The place a carried item takes among items in a grid. `middles` is the middle of every place, in
 * order, `point` the middle of the carried item, and `current` the place it holds now. It keeps that
 * place until it is clearly closer to another: closer by `DRAG_STEADY_SHARE` of the way between them.
 */
export function steadyGridPlace(middles: Point[], point: Point, current: number): number {
  const nearest = nearestPlace(middles, point);
  const held = middles[current];
  if (nearest === current || !held) return nearest;
  const far = (middle: Point) => Math.hypot(middle.x - point.x, middle.y - point.y);
  const between = Math.hypot(middles[nearest].x - held.x, middles[nearest].y - held.y);
  return far(held) - far(middles[nearest]) > between * DRAG_STEADY_SHARE ? nearest : current;
}

/**
 * The place a carried row takes among the other rows of one column. `otherMiddles` is the vertical
 * middle of every other row, top to bottom, `middleY` the middle of the carried row, and `current` the
 * place it holds now. It lands below every row whose middle it has passed, and to change place it must
 * pass a middle by `slack`, so resting on a middle changes nothing.
 */
export function steadyRowPlace(otherMiddles: number[], middleY: number, current: number, slack: number): number {
  const least = dropPosition(otherMiddles, middleY - slack);
  const most = dropPosition(otherMiddles, middleY + slack);
  return Math.max(least, Math.min(current, most));
}

/**
 * Where each item is shown while the item at `from` is carried to `to`: for every item, in its first
 * order, the place it has in the new one. The items between the two places each move one place over.
 */
export function placesWhileCarried(count: number, from: number, to: number): number[] {
  return Array.from({ length: count }, (_, at) => {
    if (at === from) return to;
    if (from < to && at > from && at <= to) return at - 1;
    if (to < from && at >= to && at < from) return at + 1;
    return at;
  });
}

/**
 * How far to scroll, in one frame, while something is carried near the top or bottom of what scrolls.
 * `pointerY` is the pointer, `view` the top and bottom of the part of the scrolling area that is on
 * screen, and `items` the top and bottom of everything being ordered, all in the window's pixels.
 * Negative is up. It is 0 away from the edges, and 0 when the items already end inside the view on
 * that side: scrolling further would show nothing new, and carries the page away under the pointer.
 */
export function edgeScroll(
  pointerY: number,
  view: { top: number; bottom: number },
  items: { top: number; bottom: number },
  edge: number,
  step: number,
): number {
  if (pointerY < view.top + edge && items.top < view.top) return -step;
  if (pointerY > view.bottom - edge && items.bottom > view.bottom) return step;
  return 0;
}

/**
 * How much the whole page is enlarged on a big screen: 1 on a laptop, more on a wider screen.
 * The rule and its numbers are in app/globals.css, under "Big screens".
 *
 * A pointer event counts in screen pixels. Sizes written in CSS, and sizes read with
 * `offsetWidth` or a ResizeObserver, count in the page's own pixels, which are this
 * many times bigger. Divide a pointer distance by this before comparing it with a
 * size or using it to move something.
 */
export function pageScale(): number {
  return Number(getComputedStyle(document.documentElement).zoom) || 1;
}

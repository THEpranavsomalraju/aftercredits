/**
 * Which tab the arrow keys move to. Left and Right wrap around the ends,
 * Home and End jump to the first and last tab. Any other key stays put.
 */
export function nextTabIndex(current: number, key: string, count: number): number {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return current;
}

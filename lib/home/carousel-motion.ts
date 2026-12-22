/** The arithmetic behind the home carousel. Positions are counted in posters: 2.5 is halfway between the third and fourth. */

/** Wraps any index into 0..count-1, so the carousel can loop. */
export function wrapIndex(index: number, count: number): number {
  return count > 0 ? ((index % count) + count) % count : 0;
}

/** How far poster `index` is from `position`, going the short way round a loop of `count`. Negative is to the left. */
export function nearestOffset(index: number, position: number, count: number): number {
  if (count <= 0) return 0;
  return wrapIndex(index - position + count / 2, count) - count / 2;
}

/** Where a flick comes to rest: the whole poster nearest to where the throw would carry, at most `reach` away. */
export function restAfterFlick(position: number, speed: number, reach = 3): number {
  const thrown = Math.max(-reach, Math.min(reach, speed * 0.18));
  return Math.round(position + thrown);
}

/**
 * One step of a spring that settles on `target` without bouncing.
 * Takes and returns [position, speed], in posters and posters per second.
 */
export function springStep(
  position: number,
  speed: number,
  target: number,
  seconds: number,
  stiffness = 11,
): [number, number] {
  const pull = (target - position) * stiffness * stiffness - speed * 2 * stiffness;
  const nextSpeed = speed + pull * seconds;
  return [position + nextSpeed * seconds, nextSpeed];
}

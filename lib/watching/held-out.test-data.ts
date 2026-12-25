import type { LabelledLine } from "./lines.test-data";

/**
 * The unseen set (#353): lines the rest of the team wrote. They say how good the reader is on lines nobody wrote it for.
 *
 * Whoever works on the reader does not open this file, and nothing in lib/watching is changed because of a line in it.
 * It is run, and the number is the number. If it is too low, the misses are looked at together and a new set is drawn.
 *
 * Empty until those lines are in.
 */
export const HELD_OUT: LabelledLine[] = [];

// Splits the labelled set once into a tuning part and a held-out part, and writes the part into each review (#310).
//
//   node scripts/review-check/split.mjs
//
// A prompt is tuned against "tune" only. "held-out" is looked at once, to see whether the tuning carried over.
// Never read the held-out failures while changing the prompt: the moment you do, they are tuning cases too.
//
// The split is fixed by the seed below, so running this again changes nothing. About three in ten of each
// category are held out. A review said several ways (a pair) goes to one part whole, or the held-out part would
// have been seen through its twins. A review that already has a part keeps it, so adding reviews later never
// moves an old one across. It calls no API.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEED = 310;
const HELD_OUT_SHARE = 0.3;
const path = fileURLToPath(new URL("./reviews.json", import.meta.url));

/** A small seeded generator (mulberry32), so the same seed always gives the same split. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const file = JSON.parse(readFileSync(path, "utf8"));
const random = seeded(SEED);
const categories = [...new Set(file.reviews.map((review) => review.category))];
for (const category of categories) {
  const fresh = file.reviews.filter((review) => review.category === category && !review.split);
  // One group for each pair, and one for each review that stands alone.
  const groups = new Map();
  for (const review of fresh) {
    const key = review.pair ? `pair:${review.pair}` : review.id;
    groups.set(key, [...(groups.get(key) ?? []), review]);
  }
  const shuffled = [...groups.values()];
  for (let at = shuffled.length - 1; at > 0; at -= 1) {
    const other = Math.floor(random() * (at + 1));
    [shuffled[at], shuffled[other]] = [shuffled[other], shuffled[at]];
  }
  const wanted = Math.round(fresh.length * HELD_OUT_SHARE);
  let held = 0;
  for (const group of shuffled) {
    const part = held < wanted ? "held-out" : "tune";
    if (part === "held-out") held += group.length;
    for (const review of group) review.split = part;
  }
}
file.split = { seed: SEED, heldOutShare: HELD_OUT_SHARE, by: "category, with every variant of a pair in one part" };
writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
const count = (part) => file.reviews.filter((review) => review.split === part).length;
console.log(`tune ${count("tune")}, held-out ${count("held-out")}`);

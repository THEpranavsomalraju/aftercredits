import type { Person } from "@/lib/films/types";

// The six made-up people from design/demo.html. For development only.
export const demoPeople: Person[] = [
  { name: "marlowe", color: "#8fd3c1" },
  { name: "tessitura", color: "#f2c46d" },
  { name: "ojas_k", color: "#a9b8f5" },
  { name: "reelgrief", color: "#f59a86" },
  { name: "dollyzoom", color: "#c7a4ec" },
  { name: "nitrate", color: "#b7d67a" },
];

/** The people the demo viewer follows. */
export const demoFollowing = ["marlowe", "tessitura", "reelgrief"];

/**
 * How close each person's taste is to the demo viewer's, as a match percent. Made up, like the
 * rest of the demo. Nobody has a match with nitrate. Stored matches (#51) replace this.
 */
export const demoMatches: Record<string, number> = {
  marlowe: 94,
  tessitura: 71,
  reelgrief: 58,
  ojas_k: 82,
  dollyzoom: 37,
};

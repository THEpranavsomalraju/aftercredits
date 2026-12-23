import { RANDOM_USERNAME_NUMBER_MAX, RANDOM_USERNAME_NUMBER_MIN } from "@/lib/config";

// Random usernames: a word for how something looks or feels, then a word from film-making or the cinema.
// The test next to this file checks every pair, with every number, against the rules for a username.
//
// Before you add a word, read it next to every word in the other list. Leave it out when any pair is rude,
// or is a real person, a film's title or a brand. An adjective has at most 7 letters and a film word at most 9.

export const ADJECTIVES = [
  "breezy",
  "brisk",
  "cheery",
  "cozy",
  "crisp",
  "curious",
  "dapper",
  "dappled",
  "dreamy",
  "dusty",
  "earnest",
  "faded",
  "foggy",
  "frosty",
  "gentle",
  "gilded",
  "gleeful",
  "grainy",
  "hazy",
  "hopeful",
  "humble",
  "hushed",
  "jolly",
  "lucid",
  "mellow",
  "merry",
  "moonlit",
  "nimble",
  "patient",
  "plucky",
  "polite",
  "quiet",
  "roaming",
  "rustic",
  "sleepy",
  "snowy",
  "starlit",
  "sunlit",
  "tidy",
  "trusty",
  "wistful",
  "woolly",
] as const;

export const FILM_WORDS = [
  "aperture",
  "backdrop",
  "backlot",
  "balcony",
  "callsheet",
  "celluloid",
  "cinema",
  "costume",
  "credits",
  "curtain",
  "cutaway",
  "dissolve",
  "epilogue",
  "filmstrip",
  "flashback",
  "foyer",
  "lantern",
  "lens",
  "marquee",
  "matinee",
  "montage",
  "newsreel",
  "popcorn",
  "projector",
  "prologue",
  "reel",
  "screen",
  "script",
  "shutter",
  "slate",
  "spool",
  "spotlight",
  "sprocket",
  "subtitle",
  "ticket",
  "tripod",
  "voiceover",
] as const;

/** A random username, such as "grainy_projector", or "grainy_projector_42" when a number is asked for. */
export function randomUsername({ withNumber = false } = {}): string {
  const words = `${pick(ADJECTIVES)}_${pick(FILM_WORDS)}`;
  if (!withNumber) return words;
  const numbers = RANDOM_USERNAME_NUMBER_MAX - RANDOM_USERNAME_NUMBER_MIN + 1;
  return `${words}_${RANDOM_USERNAME_NUMBER_MIN + Math.floor(Math.random() * numbers)}`;
}

/** The name shown for a person who was given a random username: "Grainy Projector 42". */
export function displayNameFrom(username: string): string {
  return username
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function pick(words: readonly string[]): string {
  return words[Math.floor(Math.random() * words.length)];
}

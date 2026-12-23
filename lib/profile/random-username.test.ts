import { afterEach, expect, it, vi } from "vitest";
import { RANDOM_USERNAME_NUMBER_MAX, RANDOM_USERNAME_NUMBER_MIN } from "@/lib/config";
import { ADJECTIVES, displayNameFrom, FILM_WORDS, randomUsername } from "./random-username";
import { usernameSchema } from "./username";

afterEach(() => {
  vi.restoreAllMocks();
});

it("passes the rules for a username, whichever words and number come out", () => {
  const pairs = ADJECTIVES.flatMap((adjective) => FILM_WORDS.map((word) => `${adjective}_${word}`));
  expect(new Set(pairs).size).toBe(ADJECTIVES.length * FILM_WORDS.length);
  // Every number has two digits, so one is enough to check the length.
  expect(String(RANDOM_USERNAME_NUMBER_MIN)).toHaveLength(String(RANDOM_USERNAME_NUMBER_MAX).length);
  const names = pairs.flatMap((pair) => [pair, `${pair}_${RANDOM_USERNAME_NUMBER_MAX}`]);
  expect(names.filter((name) => usernameSchema.safeParse(name).data !== name)).toEqual([]);
});

it.each([
  [0, "breezy_aperture", `breezy_aperture_${RANDOM_USERNAME_NUMBER_MIN}`],
  [1 - Number.EPSILON, "woolly_voiceover", `woolly_voiceover_${RANDOM_USERNAME_NUMBER_MAX}`],
])("stays inside the lists and the numbers for a roll of %d", (roll, plain, numbered) => {
  vi.spyOn(Math, "random").mockReturnValue(roll);
  expect(randomUsername()).toBe(plain);
  expect(randomUsername({ withNumber: true })).toBe(numbered);
});

it("gives a name that reads as words", () => {
  expect(displayNameFrom("grainy_projector_42")).toBe("Grainy Projector 42");
});

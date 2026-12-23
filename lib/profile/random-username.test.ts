import { afterEach, describe, expect, it, vi } from "vitest";
import { RANDOM_USERNAME_NUMBER_MAX, RANDOM_USERNAME_NUMBER_MIN } from "@/lib/config";
import { profileDetailsSchema } from "./details";
import { ADJECTIVES, displayNameFrom, FILM_WORDS, randomUsername } from "./random-username";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every username that can come out: each pair of words, alone and with each number. */
function everyUsername(): string[] {
  const names: string[] = [];
  for (const adjective of ADJECTIVES) {
    for (const word of FILM_WORDS) {
      names.push(`${adjective}_${word}`);
      for (let number = RANDOM_USERNAME_NUMBER_MIN; number <= RANDOM_USERNAME_NUMBER_MAX; number++) {
        names.push(`${adjective}_${word}_${number}`);
      }
    }
  }
  return names;
}

describe("random usernames", () => {
  it("all pass the rules, unchanged, together with the name made from them", () => {
    const refused = everyUsername().filter((username) => {
      const checked = profileDetailsSchema.safeParse({ username, displayName: displayNameFrom(username), about: "" });
      return !checked.success || checked.data.username !== username;
    });
    expect(refused).toEqual([]);
  });

  it("use each word once", () => {
    const words = [...ADJECTIVES, ...FILM_WORDS];
    expect(new Set(words).size).toBe(words.length);
  });

  it("are only ever one of those, from the lowest roll to the highest", () => {
    const every = new Set(everyUsername());
    for (const roll of [0, 0.25, 0.5, 0.75, 1 - Number.EPSILON]) {
      vi.spyOn(Math, "random").mockReturnValue(roll);
      expect(every).toContain(randomUsername());
      expect(every).toContain(randomUsername({ withNumber: true }));
    }
  });

  it("have a number only when one is asked for", () => {
    expect(randomUsername()).toMatch(/^[a-z]+_[a-z]+$/);
    expect(randomUsername({ withNumber: true })).toMatch(/^[a-z]+_[a-z]+_\d+$/);
  });
});

describe("the name made from a random username", () => {
  it("reads as words", () => {
    expect(displayNameFrom("grainy_projector")).toBe("Grainy Projector");
    expect(displayNameFrom("grainy_projector_42")).toBe("Grainy Projector 42");
  });
});

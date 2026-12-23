import type { CardFilmFacts, CardLog } from "./films";

// For tests only. A made-up log of any size, the same on every run: a seeded generator makes it.
// Every film, person and rating in it is invented. Nothing here imports the app, so the browser tests can use it too.

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ADJECTIVES = "Long Quiet Last Distant Pale Northern Hollow Bright Second Late Broken Hidden Low Slow Empty Silver Red Blue Small Open Lost Final Golden Cold Far Tall Narrow Early Other Borrowed".split(" ");
const NOUNS = "Harbour Road Room Garden River Letter Station Field House Season Bridge Shore Window Signal Orchard Mirror Border Hour Crossing Tide Lantern Valley Witness Echo Harvest Passage Island Engine Daughter Stranger Winter Summer Train Street Coast Kitchen Ferry Alibi Verdict Parade".split(" ");
const PLACES = "Lisbon Osaka Trieste Marseille Tangier Oslo Havana Dakar Busan Lyon Porto Naples Tbilisi Montevideo Kyoto Turin Antwerp Valparaíso".split(" ");
const FIRST_NAMES = "Ana Jun Mira Tomas Ines Kofi Leila Piotr Noor Sven Aiko Dario Greta Hamid Olu Rhea".split(" ");
const LAST_NAMES = "Reyes Sato Okafor Lindqvist Marchetti Haddad Nowak Varga Brandt Ueda Castell Moreau Asante Petrov".split(" ");
const COUNTRIES = ["France", "Japan", "United States of America", "Italy", "United Kingdom", "Germany", "Sweden", "Poland", "India", "Iran", "South Korea", "Brazil", "Mexico", "Senegal"];
const RATINGS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const RATING_WEIGHTS = [1, 2, 3, 5, 8, 14, 20, 22, 15, 10];

export type MadeUpLog = { logs: CardLog[]; films: CardFilmFacts[] };

/** How the made-up person watches: which years, how much black and white, how many films they keep private. */
export type MadeUpTaste = { middleYear?: number; yearSpread?: number; privateShare?: number; seed?: number };

/** A made-up log of `count` films. A few are seen more than once, so it has a few more logs than films. */
export function madeUpLog(count: number, taste: MadeUpTaste = {}): MadeUpLog {
  const { middleYear = 1975, yearSpread = 22, privateShare = 0, seed = 188 } = taste;
  const random = seeded(seed);
  const one = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
  const weighted = <T>(items: T[], weights: number[]): T => {
    let at = random() * weights.reduce((sum, weight) => sum + weight, 0);
    for (let i = 0; i < items.length; i++) {
      at -= weights[i];
      if (at <= 0) return items[i];
    }
    return items[items.length - 1];
  };
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const hex = () => "#" + [0, 0, 0].map(() => Math.floor(40 + random() * 200).toString(16).padStart(2, "0")).join("");
  const people = (n: number) => Array.from({ length: n }, (_, i) => `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 5 + Math.floor(i / FIRST_NAMES.length)) % LAST_NAMES.length]}`);
  const directors = people(Math.max(6, Math.ceil(count / 9)));
  const cinematographers = people(Math.max(4, Math.ceil(count / 14))).map((name) => `${name} Jr`);

  const titles = new Set<string>();
  const title = (n: number): string => {
    const kind = Math.floor(random() * 5);
    const made =
      kind === 0 ? `The ${one(ADJECTIVES)} ${one(NOUNS)}`
      : kind === 1 ? `${one(ADJECTIVES)} ${one(NOUNS)}`
      : kind === 2 ? `A ${one(NOUNS)} in ${one(PLACES)}`
      : kind === 3 ? `${one(NOUNS)} and ${one(NOUNS)}`
      : `${one(PLACES)}, ${one(ADJECTIVES)} ${one(NOUNS)}`;
    const unique = titles.has(made) ? `${made} ${n}` : made;
    titles.add(unique);
    return unique;
  };

  const films: CardFilmFacts[] = [];
  const logs: CardLog[] = [];
  const firstDay = Date.parse("2012-03-04T00:00:00Z");
  const lastDay = Date.parse("2026-12-19T00:00:00Z");
  for (let n = 0; n < count; n++) {
    const year = Math.min(2026, Math.max(1921, Math.round(middleYear + yearSpread * bell())));
    const blackAndWhite = random() < (year < 1950 ? 0.9 : year < 1965 ? 0.4 : 0.03);
    // The seed is in the id, so two made-up logs with different seeds never share a film.
    const id = `00000000-0000-4000-9${String(seed % 1000).padStart(3, "0")}-${String(n).padStart(12, "0")}`;
    films.push({
      id,
      title: title(n),
      year,
      accent: random() < 0.04 ? null : hex(),
      colour: random() < 0.1 ? null : blackAndWhite ? "Black and white" : "Colour",
      // The first director and the first cinematographer come up far more often than the rest.
      directors: [random() < 0.07 ? directors[0] : one(directors)],
      cinematographers: [random() < 0.06 ? cinematographers[0] : one(cinematographers)],
      countries: [weighted(COUNTRIES, COUNTRIES.map((_, i) => 1 / (i + 1)))],
    });
    const rating = random() < 0.04 ? null : weighted(RATINGS, RATING_WEIGHTS);
    const viewings = rating !== null && rating >= 4 && random() < 0.12 ? 2 + Math.floor(random() * random() * 4) : 1;
    const onlyMe = random() < privateShare;
    for (let viewing = 0; viewing < viewings; viewing++) {
      const day = new Date(firstDay + ((lastDay - firstDay) * (n + viewing * 0.37)) / count).toISOString();
      logs.push({ filmId: id, rating, watchedOn: day.slice(0, 10), rewatch: viewing > 0, didNotFinish: false, onlyMe, loggedAt: day, changedAt: day });
    }
  }
  return { logs, films };
}

import { AWARD_NAMES } from "@/lib/wikidata/recognition";

// Every award a film page can show, and what we need to know about each one to read it from two places:
// Wikidata, which names an award by its page id, and Wikipedia, which names it in words in a table.
//
// An award is known by the name we print. Two Wikidata pages with the same name are one award.
// An award that is not here is never shown, however it is written.

/**
 * More awards than the first table in lib/wikidata/recognition.ts, mostly the ones given to a person.
 * They follow that table in order, so a festival's top prize still comes before an acting prize of the same year.
 * Each page id was checked against Wikidata in December 2026: the page is the award itself, not a ceremony.
 */
export const MORE_AWARD_NAMES: [id: string, name: string][] = [
  ["Q727328", "Academy Honorary Award"],
  ["Q840286", "Best Actress, Cannes Film Festival"],
  ["Q586140", "Best Actor, Cannes Film Festival"],
  ["Q2089918", "Volpi Cup for Best Actress"],
  ["Q2089923", "Volpi Cup for Best Actor"],
  ["Q376834", "Silver Bear for Best Actress"],
  ["Q819973", "Silver Bear for Best Actor"],
  ["Q3774974", "Grand Jury Prize, Sundance Film Festival"],
  ["Q39087364", "People's Choice Award, Toronto International Film Festival"],
  ["Q1700510", "Golden Leopard"],
  ["Q787131", "BAFTA Award for Best Direction"],
  ["Q687123", "BAFTA Award for Best Actress"],
  ["Q400007", "BAFTA Award for Best Actor"],
  ["Q787123", "BAFTA Award for Best Supporting Actress"],
  ["Q548389", "BAFTA Award for Best Supporting Actor"],
  ["Q24137", "César Award for Best Director"],
  ["Q24241", "César Award for Best Actress"],
  ["Q900494", "César Award for Best Actor"],
  ["Q586356", "Golden Globe for Best Director"],
  ["Q463085", "Golden Globe for Best Actress, Drama"],
  ["Q593098", "Golden Globe for Best Actor, Drama"],
  ["Q1011564", "Golden Globe for Best Actress, Musical or Comedy"],
  ["Q181883", "Golden Globe for Best Actor, Musical or Comedy"],
  ["Q822907", "Golden Globe for Best Supporting Actress"],
  ["Q723830", "Golden Globe for Best Supporting Actor"],
  ["Q849124", "Golden Globe for Best Screenplay"],
  ["Q387380", "Golden Globe for Best Non-English Language Film"],
];

const ALL_AWARD_NAMES = [...AWARD_NAMES, ...MORE_AWARD_NAMES];

const nameOfAwardId = new Map(ALL_AWARD_NAMES);
// Where each name first comes in the two tables. A lower number is a bigger award.
const placeOfAwardName = new Map<string, number>();
ALL_AWARD_NAMES.forEach(([, name], place) => {
  if (!placeOfAwardName.has(name)) placeOfAwardName.set(name, place);
});

/** The name we print for the award on this Wikidata page. Undefined for a page that is not an award we show. */
export function awardNameOfId(wikidataId: string): string | undefined {
  return nameOfAwardId.get(wikidataId);
}

/** Where an award comes among all of them. A lower number is a bigger award. */
export function placeOfAward(name: string): number {
  return placeOfAwardName.get(name) ?? ALL_AWARD_NAMES.length;
}

/**
 * The awards given to people for their work on a film, not to the film.
 * We only show one of these with the name of who it went to.
 * An award that is not listed here is the film's own, and shows without a name.
 */
export const PERSON_AWARDS = new Set([
  "Academy Award for Best Director",
  "Academy Award for Best Actor",
  "Academy Award for Best Actress",
  "Academy Award for Best Supporting Actor",
  "Academy Award for Best Supporting Actress",
  "Academy Award for Best Original Screenplay",
  "Academy Award for Best Adapted Screenplay",
  "Academy Award for Best Cinematography",
  "Academy Award for Best Film Editing",
  "Academy Award for Best Original Score",
  "Academy Award for Best Production Design",
  "Academy Award for Best Costume Design",
  "Academy Award for Best Makeup and Hairstyling",
  "Academy Award for Best Sound",
  "Academy Award for Best Sound Editing",
  "Academy Award for Best Visual Effects",
  "Best Director, Cannes Film Festival",
  "Silver Bear for Best Director",
  "Best Actress, Cannes Film Festival",
  "Best Actor, Cannes Film Festival",
  "Volpi Cup for Best Actress",
  "Volpi Cup for Best Actor",
  "Silver Bear for Best Actress",
  "Silver Bear for Best Actor",
  "BAFTA Award for Best Direction",
  "BAFTA Award for Best Actress",
  "BAFTA Award for Best Actor",
  "BAFTA Award for Best Supporting Actress",
  "BAFTA Award for Best Supporting Actor",
  "César Award for Best Director",
  "César Award for Best Actress",
  "César Award for Best Actor",
  "Golden Globe for Best Director",
  "Golden Globe for Best Actress, Drama",
  "Golden Globe for Best Actor, Drama",
  "Golden Globe for Best Actress, Musical or Comedy",
  "Golden Globe for Best Actor, Musical or Comedy",
  "Golden Globe for Best Supporting Actress",
  "Golden Globe for Best Supporting Actor",
  "Golden Globe for Best Screenplay",
]);

/**
 * True for an acting award. Several actors from one film can each be up for the same one,
 * so it is the only kind of award one person can win while another from the same film is only nominated.
 */
export function isActingAward(name: string): boolean {
  return /\b(Actor|Actress)\b/.test(name);
}

/**
 * True for an award given at a yearly ceremony that honours the films of the year before: the Academy
 * Awards, the Golden Globes, the BAFTAs and the Césars. A source that knows only a year for one of these
 * may mean the film's year or the ceremony's. A festival's prize, given the year the film is shown, has no such doubt.
 */
export function isCeremonyAward(name: string): boolean {
  return /^(Academy|BAFTA Award|César Award|Golden Globe)\b/.test(name);
}

/** True for an award given to a person, which we show with their name. */
export function isPersonAward(name: string): boolean {
  return PERSON_AWARDS.has(name);
}

/**
 * Who gives the awards, each with the ways a Wikipedia table writes their name.
 * The names are compared after plainWords(), and after a leading "75th" or "2018" is taken off.
 */
type Giver = "academy" | "globes" | "bafta" | "cesar" | "cannes" | "venice" | "berlin" | "sundance" | "toronto" | "locarno";

const AWARD_GIVERS: Record<Giver, string[]> = {
  academy: ["academy awards", "academy award", "oscars"],
  globes: ["golden globe awards", "golden globe award", "golden globes"],
  bafta: ["british academy film awards", "bafta film awards", "bafta awards", "bafta award", "bafta"],
  cesar: ["cesar awards", "cesar award"],
  cannes: ["cannes film festival"],
  venice: ["venice film festival", "venice international film festival"],
  berlin: ["berlin international film festival", "berlin film festival", "berlinale"],
  sundance: ["sundance film festival"],
  toronto: ["toronto international film festival"],
  locarno: ["locarno film festival", "locarno international film festival", "locarno festival"],
};

/**
 * How a Wikipedia table names each award: who gives it, then the ways the category is written.
 * Categories are compared whole, after plainWords(), so "Best Actor" never matches "Best Supporting Actor".
 * A category that could be two awards (the Academy's plain "Best Screenplay", the Globes' "Best Foreign Film",
 * which was once two categories) is left out on purpose: we would rather show nothing than the wrong award.
 */
export const WRITTEN_AS: [name: string, giver: Giver, categories: string[]][] = [
  ["Palme d'Or", "cannes", ["palme d or", "grand prix du festival international du film"]],
  // No "Grand Prix" for Cannes: from 1964 to 1974 that was the name of its top prize, so the words alone are not safe.
  ["Best Director, Cannes Film Festival", "cannes", ["best director"]],
  ["Best Actress, Cannes Film Festival", "cannes", ["best actress"]],
  ["Best Actor, Cannes Film Festival", "cannes", ["best actor"]],
  ["Golden Lion", "venice", ["golden lion"]],
  ["Grand Jury Prize, Venice Film Festival", "venice", ["grand jury prize"]],
  ["Volpi Cup for Best Actress", "venice", ["volpi cup for best actress", "best actress"]],
  ["Volpi Cup for Best Actor", "venice", ["volpi cup for best actor", "best actor"]],
  ["Golden Bear", "berlin", ["golden bear"]],
  ["Silver Bear Grand Jury Prize", "berlin", ["silver bear grand jury prize", "grand jury prize"]],
  ["Silver Bear for Best Director", "berlin", ["silver bear for best director", "best director"]],
  ["Silver Bear for Best Actress", "berlin", ["silver bear for best actress", "best actress"]],
  ["Silver Bear for Best Actor", "berlin", ["silver bear for best actor", "best actor"]],
  ["Grand Jury Prize, Sundance Film Festival", "sundance", ["grand jury prize dramatic", "u s grand jury prize dramatic", "grand jury prize u s dramatic"]],
  ["People's Choice Award, Toronto International Film Festival", "toronto", ["people s choice award"]],
  ["Golden Leopard", "locarno", ["golden leopard"]],

  ["Academy Honorary Award", "academy", ["honorary award", "honorary foreign language film award", "special foreign language film award"]],
  ["Academy Award for Best Picture", "academy", ["best picture", "best motion picture", "outstanding motion picture", "outstanding production"]],
  ["Academy Award for Best Director", "academy", ["best director", "best directing"]],
  ["Academy Award for Best Actor", "academy", ["best actor", "best actor in a leading role"]],
  ["Academy Award for Best Actress", "academy", ["best actress", "best actress in a leading role"]],
  ["Academy Award for Best Supporting Actor", "academy", ["best supporting actor", "best actor in a supporting role"]],
  ["Academy Award for Best Supporting Actress", "academy", ["best supporting actress", "best actress in a supporting role"]],
  ["Academy Award for Best Original Screenplay", "academy", ["best original screenplay", "best writing original screenplay", "best story and screenplay written directly for the screen"]],
  ["Academy Award for Best Adapted Screenplay", "academy", ["best adapted screenplay", "best writing adapted screenplay", "best screenplay based on material from another medium"]],
  ["Academy Award for Best Cinematography", "academy", ["best cinematography", "best cinematography color", "best cinematography black and white"]],
  ["Academy Award for Best Film Editing", "academy", ["best film editing", "best editing"]],
  ["Academy Award for Best Original Score", "academy", ["best original score", "best original dramatic score"]],
  ["Academy Award for Best Production Design", "academy", ["best production design", "best art direction"]],
  ["Academy Award for Best Costume Design", "academy", ["best costume design"]],
  ["Academy Award for Best Makeup and Hairstyling", "academy", ["best makeup and hairstyling", "best makeup"]],
  ["Academy Award for Best Sound", "academy", ["best sound", "best sound mixing"]],
  ["Academy Award for Best Sound Editing", "academy", ["best sound editing"]],
  ["Academy Award for Best Visual Effects", "academy", ["best visual effects"]],
  ["Academy Award for Best International Feature Film", "academy", ["best international feature film", "best international feature", "best foreign language film"]],
  ["Academy Award for Best Animated Feature", "academy", ["best animated feature", "best animated feature film"]],
  ["Academy Award for Best Documentary Feature Film", "academy", ["best documentary feature", "best documentary feature film"]],

  ["BAFTA Award for Best Film", "bafta", ["best film", "best film from any source"]],
  ["BAFTA Award for Best Direction", "bafta", ["best direction", "best director"]],
  ["BAFTA Award for Best Actress", "bafta", ["best actress", "best actress in a leading role"]],
  ["BAFTA Award for Best Actor", "bafta", ["best actor", "best actor in a leading role"]],
  ["BAFTA Award for Best Supporting Actress", "bafta", ["best supporting actress", "best actress in a supporting role"]],
  ["BAFTA Award for Best Supporting Actor", "bafta", ["best supporting actor", "best actor in a supporting role"]],

  ["César Award for Best Film", "cesar", ["best film"]],
  ["César Award for Best Director", "cesar", ["best director"]],
  ["César Award for Best Actress", "cesar", ["best actress"]],
  ["César Award for Best Actor", "cesar", ["best actor"]],

  ["Golden Globe for Best Motion Picture, Drama", "globes", ["best motion picture drama"]],
  ["Golden Globe for Best Motion Picture, Musical or Comedy", "globes", ["best motion picture musical or comedy", "best motion picture comedy or musical"]],
  ["Golden Globe for Best Director", "globes", ["best director", "best director motion picture"]],
  ["Golden Globe for Best Actress, Drama", "globes", ["best actress motion picture drama", "best actress in a motion picture drama"]],
  ["Golden Globe for Best Actor, Drama", "globes", ["best actor motion picture drama", "best actor in a motion picture drama"]],
  ["Golden Globe for Best Actress, Musical or Comedy", "globes", ["best actress motion picture musical or comedy", "best actress motion picture comedy or musical", "best actress in a motion picture musical or comedy", "best actress in a motion picture comedy or musical"]],
  ["Golden Globe for Best Actor, Musical or Comedy", "globes", ["best actor motion picture musical or comedy", "best actor motion picture comedy or musical", "best actor in a motion picture musical or comedy", "best actor in a motion picture comedy or musical"]],
  ["Golden Globe for Best Supporting Actress", "globes", ["best supporting actress", "best supporting actress motion picture", "best supporting actress in a motion picture"]],
  ["Golden Globe for Best Supporting Actor", "globes", ["best supporting actor", "best supporting actor motion picture", "best supporting actor in a motion picture"]],
  ["Golden Globe for Best Screenplay", "globes", ["best screenplay", "best screenplay motion picture"]],
  ["Golden Globe for Best Non-English Language Film", "globes", ["best non english language film", "best motion picture non english language", "best foreign language film", "best motion picture foreign language"]],
];

const giverWrittenAs = new Map<string, Giver>();
for (const [giver, names] of Object.entries(AWARD_GIVERS)) {
  for (const name of names) giverWrittenAs.set(name, giver as Giver);
}

// "academy|best picture" gives "Academy Award for Best Picture".
const awardWrittenAs = new Map<string, string>();
for (const [name, giver, categories] of WRITTEN_AS) {
  for (const category of categories) awardWrittenAs.set(`${giver}|${category}`, name);
}

/**
 * Text as plain lower-case words, so the same name written two ways compares equal:
 * "Best Motion Picture – Musical or Comedy" and "Best Motion Picture: Musical or Comedy" both give
 * "best motion picture musical or comedy", and "César" gives "cesar".
 */
export function plainWords(text: string): string {
  return (
    text
      // Splitting letters from their accents, then dropping the accents, turns "é" into "e".
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim()
  );
}

/** A giver's name alone: "75th golden globe awards", "2019 cannes film festival" and "academy awards 2018" lose their numbers. */
function giverOf(written: string): Giver | undefined {
  const alone = plainWords(written)
    .replace(/^\d+(st|nd|rd|th) /, "")
    .replace(/^\d{4} /, "")
    .replace(/ \d{4}$/, "");
  return giverWrittenAs.get(alone);
}

/**
 * The award a Wikipedia table row is about, from who gave it ("75th Golden Globe Awards") and the
 * category ("Best Motion Picture – Musical or Comedy"). Undefined unless both are written in a way we know.
 */
export function awardWritten(giver: string, category: string): string | undefined {
  const known = giverOf(giver);
  if (known === undefined) return undefined;
  // Some tables repeat the giver in the category: "BAFTA Award for Best Film".
  const categoryAlone = plainWords(category).replace(/^(academy|golden globe|bafta|cesar) awards? for /, "");
  return awardWrittenAs.get(`${known}|${categoryAlone}`);
}

/**
 * The givers that number their ceremonies and have held exactly one every year, so the number gives the year:
 * ceremony number N was held in the year N + add. "from" is the first ceremony this is true for. Before it,
 * the Academy once held two ceremonies in a year and skipped a year, and the British Academy held two in 1949.
 * Festivals are not here: Cannes, Venice and Berlin have all skipped years.
 */
const CEREMONY_YEARS: Partial<Record<Giver, { from: number; add: number }>> = {
  academy: { from: 6, add: 1928 }, // the 6th was in 1934, the 90th in 2018
  globes: { from: 1, add: 1943 }, // the 1st was in 1944, the 75th in 2018
  bafta: { from: 3, add: 1947 }, // the 3rd was in 1950, the 71st in 2018
  cesar: { from: 1, add: 1975 }, // the 1st was in 1976, the 43rd in 2018
};

/**
 * The year of a numbered ceremony: "49th Academy Awards" gives 1977.
 * Undefined for a ceremony with no number, an early one, and a giver whose ceremonies were not yearly.
 */
export function ceremonyYear(written: string): number | undefined {
  const numbered = /^(\d+)(st|nd|rd|th) /.exec(plainWords(written));
  const giver = giverOf(written);
  const years = giver === undefined ? undefined : CEREMONY_YEARS[giver];
  if (!numbered || !years) return undefined;
  const number = Number(numbered[1]);
  return number >= years.from ? number + years.add : undefined;
}

import type { FilmCut } from "@/lib/config";

// Every settled name the reader knows (lib/watching/read.ts), with the other ways people write it.
//
// To add one, add a row. Write every spelling in lower case with straight apostrophes. A hyphen counts as a
// space, so "blu ray" also covers "blu-ray". Then add a line or two with it to lines.test-data.ts.

/**
 * When a spelling counts.
 * - "anywhere": it means this wherever it stands: "netflix".
 * - "alone": it also means other things, so it counts only as a phrase of its own: "prime, at home" and
 *   "prime with Sam", and not "prime seats".
 * - "last": it counts wherever its phrase ends: "with Sam again", and not "Never Again double bill".
 * - "on": it is often a person or a plain word, so it counts only after "on" or "via": "on max", and not "max".
 */
export type Counts = "anywhere" | "alone" | "last" | "on";

export type Kind = "service" | "chain" | "format" | "setting" | "cut" | "alone" | "again";

type Name<Value extends string> = {
  name: Value;
  /** Spellings that count anywhere. */
  anywhere?: string[];
  /** Spellings that count only as a phrase of their own. */
  alone?: string[];
  /** Spellings that count only where their phrase ends. */
  last?: string[];
  /** Spellings that count only after "on" or "via". */
  on?: string[];
  /** Spellings one letter away from a real word or another name, so a typo of them is never forgiven. */
  exact?: string[];
};

/** Streaming and rental services. */
export const SERVICES: Name<string>[] = [
  { name: "Netflix", anywhere: ["netflix", "nflx"] },
  { name: "Prime Video", anywhere: ["amazon prime video", "prime video", "amazon prime", "amazon video"], alone: ["prime"], on: ["amazon"] },
  // Before Disney+, because the longer name is the one that is meant.
  { name: "Hotstar", anywhere: ["disney+ hotstar", "disney plus hotstar", "jiohotstar", "hotstar"] },
  { name: "Disney+", anywhere: ["disney+", "disney plus"], on: ["disney"] },
  { name: "Hulu", anywhere: ["hulu"] },
  { name: "HBO Max", anywhere: ["hbo max", "hbomax", "hbo"], on: ["max"] },
  { name: "Apple TV", anywhere: ["apple tv+", "apple tv plus", "apple tv", "appletv+", "appletv", "itunes"] },
  { name: "Paramount+", anywhere: ["paramount+", "paramount plus"] },
  { name: "Peacock", alone: ["peacock"] },
  { name: "MUBI", anywhere: ["mubi"] },
  { name: "Criterion Channel", anywhere: ["criterion channel"], on: ["criterion"] },
  // A bare "shudder" may be what the film did to someone.
  { name: "Shudder", on: ["shudder"] },
  { name: "Tubi", anywhere: ["tubi"] },
  { name: "Kanopy", anywhere: ["kanopy"], exact: ["kanopy"] },
  { name: "Hoopla", alone: ["hoopla"] },
  { name: "Pluto TV", anywhere: ["pluto tv"] },
  { name: "Plex", alone: ["plex"] },
  { name: "YouTube", anywhere: ["youtube", "you tube"] },
  { name: "Google Play", anywhere: ["google play"] },
  { name: "Fandango at Home", anywhere: ["fandango at home", "vudu"] },
  { name: "Crunchyroll", anywhere: ["crunchyroll"] },
  { name: "AMC+", anywhere: ["amc+", "amc plus"] },
  { name: "BBC iPlayer", anywhere: ["bbc iplayer", "iplayer"], exact: ["bbc iplayer", "iplayer"] },
  { name: "BFI Player", anywhere: ["bfi player"] },
  { name: "Curzon Home Cinema", anywhere: ["curzon home cinema"] },
  { name: "Sky Cinema", anywhere: ["sky cinema"] },
  { name: "NOW", anywhere: ["now tv"] },
  { name: "SonyLIV", anywhere: ["sonyliv", "sony liv"] },
  { name: "ZEE5", anywhere: ["zee5"] },
  { name: "aha", alone: ["aha"] },
];

/** Cinema chains. The words around one in a line are the rest of the cinema's name. */
export const CHAINS: Name<string>[] = [
  { name: "AMC", anywhere: ["amc"] },
  { name: "Regal", anywhere: ["regal cinemas", "regal cinema"], alone: ["regal"] },
  { name: "Cinemark", anywhere: ["cinemark"] },
  { name: "Alamo Drafthouse", anywhere: ["alamo drafthouse", "drafthouse"], alone: ["alamo"] },
  { name: "Odeon", anywhere: ["odeon"] },
  { name: "Cineworld", anywhere: ["cineworld"] },
  { name: "Vue", anywhere: ["vue cinema", "vue cinemas"], alone: ["vue"] },
  { name: "Curzon", anywhere: ["curzon"] },
  { name: "Picturehouse", anywhere: ["picturehouse"] },
  { name: "Everyman", alone: ["everyman"], exact: ["everyman"] },
  { name: "Showcase", anywhere: ["showcase cinemas", "showcase cinema"] },
  { name: "Landmark", anywhere: ["landmark theatres", "landmark theaters", "landmark theatre", "landmark theater"] },
  { name: "Marcus", anywhere: ["marcus theatres", "marcus theaters", "marcus theatre", "marcus theater"] },
  { name: "Cineplex", anywhere: ["cineplex"] },
  { name: "Harkins", anywhere: ["harkins"] },
  { name: "PVR", anywhere: ["pvr"] },
  { name: "INOX", anywhere: ["inox"] },
  { name: "Cinépolis", anywhere: ["cinepolis"] },
  { name: "Event Cinemas", anywhere: ["event cinemas"] },
  { name: "Hoyts", anywhere: ["hoyts"] },
  { name: "Pathé", alone: ["pathe"] },
  { name: "UGC", anywhere: ["ugc"] },
  { name: "Kinepolis", anywhere: ["kinepolis"] },
];

/** What kind of thing a format is, so that a laptop is never counted as a print. */
export type FormatKind = "print" | "auditorium" | "disc or tape" | "screen";

/** What the film was shown on. */
export const FORMATS: (Name<string> & { kind: FormatKind })[] = [
  { name: "70mm", kind: "print", anywhere: ["70mm", "70 mm"] },
  { name: "35mm", kind: "print", anywhere: ["35mm", "35 mm"] },
  { name: "16mm", kind: "print", anywhere: ["16mm", "16 mm"] },
  { name: "DCP", kind: "print", anywhere: ["dcp"] },
  { name: "IMAX", kind: "auditorium", anywhere: ["imax"] },
  { name: "Dolby Cinema", kind: "auditorium", anywhere: ["dolby cinema"] },
  { name: "4DX", kind: "auditorium", anywhere: ["4dx"] },
  { name: "ScreenX", kind: "auditorium", anywhere: ["screenx"], exact: ["screenx"] },
  { name: "3D", kind: "auditorium", anywhere: ["3d"] },
  {
    name: "4K Blu-ray",
    kind: "disc or tape",
    anywhere: ["4k uhd blu ray", "4k ultra hd blu ray", "ultra hd blu ray", "uhd blu ray", "4k blu ray", "4k bluray", "4k uhd", "4k ultra hd", "4k disc", "uhd"],
  },
  { name: "Blu-ray", kind: "disc or tape", anywhere: ["blu ray", "bluray", "blu rays", "blue ray", "blueray"], alone: ["bd"] },
  { name: "DVD", kind: "disc or tape", alone: ["dvd", "dvds"] },
  { name: "VHS", kind: "disc or tape", anywhere: ["vhs tape", "vhs"] },
  { name: "LaserDisc", kind: "disc or tape", anywhere: ["laserdisc", "laser disc"] },
  { name: "projector", kind: "screen", anywhere: ["home projector", "projector"] },
  { name: "laptop", kind: "screen", alone: ["laptop", "macbook"] },
  { name: "tablet", kind: "screen", alone: ["ipad", "tablet"], exact: ["tablet"] },
  { name: "phone", kind: "screen", alone: ["phone", "iphone"], exact: ["iphone"] },
  { name: "TV", kind: "screen", alone: ["smart tv", "tv", "telly", "television"] },
];

/** The kind of place, when the line says one. */
export type Setting =
  | "cinema"
  | "home"
  | "someone's home"
  | "festival"
  | "outdoor"
  | "drive-in"
  | "plane"
  | "train"
  | "bus"
  | "car"
  | "hotel"
  | "school"
  | "work";

export const SETTINGS: Name<Setting>[] = [
  {
    name: "home",
    anywhere: ["at home", "home cinema", "home theater", "home theatre", "my living room", "my couch", "my sofa", "my bed"],
    alone: ["home", "my place", "our place", "my room", "my house", "our house", "my flat", "my apartment"],
  },
  {
    name: "cinema",
    anywhere: ["in theaters", "in theatres", "in cinemas", "at the movies", "to the movies", "at the pictures", "to the pictures", "big screen", "movie theater", "movie theatre"],
    alone: ["cinema", "theater", "theatre"],
  },
  { name: "festival", anywhere: ["film festival", "film fest", "festival screening", "tiff", "sundance", "sxsw", "nyff", "berlinale", "tribeca", "telluride", "fantastic fest"] },
  { name: "outdoor", anywhere: ["outdoor screening", "outdoor cinema", "outdoor movie", "open air cinema", "open air screening", "rooftop screening", "rooftop cinema"] },
  { name: "drive-in", anywhere: ["drive in"] },
  { name: "plane", anywhere: ["in flight", "inflight", "flight home"], alone: ["plane", "airplane", "aeroplane", "flight"] },
  { name: "train", on: ["train", "train home"] },
  { name: "bus", on: ["bus", "bus home"] },
  { name: "car", anywhere: ["in the car"] },
  { name: "hotel", alone: ["hotel", "hotel room"] },
  { name: "school", anywhere: ["in class", "at school", "film class"] },
  { name: "work", anywhere: ["at work", "at the office"] },
];

/** The cuts a log can hold (FILM_CUTS). "Final cut" is not one of them, so it stays as written. */
export const CUTS: Name<FilmCut>[] = [
  { name: "directors", anywhere: ["director's cut", "directors' cut", "directors cut"] },
  { name: "extended", anywhere: ["extended cut", "extended edition", "extended editions"], alone: ["extended", "extended version"] },
  { name: "theatrical", anywhere: ["theatrical cut", "theatrical version", "theatrical release"], alone: ["theatrical"] },
  {
    name: "restoration",
    anywhere: ["4k restoration", "2k restoration", "new restoration", "digital restoration", "4k restored", "restored 4k", "4k remaster"],
    alone: ["restoration", "restored", "restored version", "remaster", "remastered"],
  },
];

/** Words for watching with nobody. Saying nothing about company is not one of them. */
export const ALONE: Name<"alone">[] = [
  { name: "alone", anywhere: ["by myself", "on my own", "just me", "solo trip"], alone: ["alone", "solo"] },
];

const TIMES = ["second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];

/** Words for a film seen before. */
export const AGAIN: Name<"again">[] = [
  {
    name: "again",
    anywhere: ["rewatch", "rewatched", "rewatching", "re watch", "re watched", "re watching"],
    last: ["again", ...TIMES.flatMap((nth) => [`${nth} time`, `${nth} time watching`, `${nth} time seeing`, `${nth} viewing`, `${nth} watch`])],
  },
];

/** One spelling, ready to be looked for word by word. */
export type Spelling = { kind: Kind; name: string; words: string[]; counts: Counts; exact: boolean };

function spellingsOf(kind: Kind, names: Name<string>[]): Spelling[] {
  return names.flatMap(({ name, anywhere = [], alone = [], last = [], on = [], exact = [] }) => {
    const all = (list: string[], counts: Counts) =>
      list.map((text): Spelling => ({ kind, name, words: text.split(" "), counts, exact: exact.includes(text) }));
    return [...all(anywhere, "anywhere"), ...all(alone, "alone"), ...all(last, "last"), ...all(on, "on")];
  });
}

/** Every spelling, the longest first, so "disney+ hotstar" is found before "disney+". */
export const SPELLINGS: Spelling[] = [
  ...spellingsOf("service", SERVICES),
  ...spellingsOf("chain", CHAINS),
  ...spellingsOf("format", FORMATS),
  ...spellingsOf("setting", SETTINGS),
  ...spellingsOf("cut", CUTS),
  ...spellingsOf("alone", ALONE),
  ...spellingsOf("again", AGAIN),
].sort((a, b) => b.words.length - a.words.length);

/** The kinds whose names may be written with a typo. The rest are plain English, where a near miss is another word. */
export const TYPO_KINDS: Kind[] = ["service", "chain", "format"];

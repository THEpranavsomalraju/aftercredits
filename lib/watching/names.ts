import type { FilmCut } from "@/lib/config";

// Every settled name the reader knows (lib/watching/read.ts), with the other ways people write it.
//
// To add one, add a row. Write every spelling in lower case with straight apostrophes. A hyphen counts as a
// space, so "blu ray" also covers "blu-ray". Then add a line or two with it to lines.test-data.ts, and lines where
// the same word means something else.

export type Kind = "service" | "chain" | "format" | "setting" | "cut" | "alone" | "again";

type Name<Value extends string> = {
  name: Value;
  /** Spellings that mean only this. */
  also?: string[];
  /** Spellings that are ordinary words too. They need more around them before they count: "home", "prime". */
  weak?: string[];
  /** Spellings that count only straight after "on" or "via": "on max", because Max is also a person. */
  on?: string[];
  /**
   * One letter may be wrong. Only for a name that no other word is a letter away from: "netfilx" can be nothing
   * else, but "youtuber" is a word, "hawkins" is a person, and "protector" is not a projector.
   */
  typos?: true;
  /** The joining words it may follow. Left out, those of its kind (see AFTER). */
  after?: string[];
};

/** The joining words a name of each kind may follow: "on Netflix", "in IMAX", "at home". */
export const AFTER: Record<Kind, string[]> = {
  service: ["on", "via", "through", "using", "with"],
  chain: ["at", "@", "to", "from"],
  format: ["on", "in", "from", "via", "using", "with", "at"],
  setting: ["in", "at", "to", "from"],
  cut: ["in", "with"],
  alone: [],
  again: ["for", "on"],
};

/** Streaming and rental services. */
export const SERVICES: Name<string>[] = [
  { name: "Netflix", also: ["netflix", "nflx"], typos: true },
  { name: "Prime Video", also: ["amazon prime video", "prime video", "amazon prime", "amazon video"], weak: ["prime"], on: ["amazon"], typos: true },
  { name: "Hotstar", also: ["disney+ hotstar", "disney plus hotstar", "jiohotstar", "hotstar"], typos: true },
  { name: "Disney+", also: ["disney+", "disney plus"], on: ["disney"], typos: true },
  { name: "Hulu", also: ["hulu"] },
  { name: "HBO Max", also: ["hbo max", "hbomax", "hbo"], on: ["max"] },
  { name: "Apple TV", also: ["apple tv+", "apple tv plus", "appletv+"], weak: ["apple tv", "appletv", "itunes"] },
  { name: "Paramount+", also: ["paramount+", "paramount plus"], typos: true },
  { name: "Peacock", weak: ["peacock"] },
  { name: "MUBI", also: ["mubi"] },
  { name: "Criterion Channel", also: ["criterion channel"], on: ["criterion"], typos: true },
  { name: "Shudder", on: ["shudder"] },
  { name: "Tubi", also: ["tubi"] },
  { name: "Kanopy", also: ["kanopy"] },
  { name: "Hoopla", on: ["hoopla"] },
  { name: "Pluto TV", also: ["pluto tv"] },
  { name: "Plex", weak: ["plex"] },
  { name: "YouTube", also: ["youtube", "you tube"] },
  { name: "Google Play", also: ["google play"] },
  { name: "Fandango at Home", also: ["fandango at home", "vudu"] },
  { name: "Crunchyroll", also: ["crunchyroll"], typos: true },
  { name: "AMC+", also: ["amc+", "amc plus"] },
  { name: "BBC iPlayer", also: ["bbc iplayer", "iplayer"] },
  { name: "BFI Player", also: ["bfi player"] },
  { name: "Curzon Home Cinema", also: ["curzon home cinema"] },
  { name: "Sky Cinema", also: ["sky cinema"] },
  { name: "NOW", also: ["now tv"] },
  { name: "SonyLIV", also: ["sonyliv", "sony liv"] },
  { name: "ZEE5", also: ["zee5"] },
  { name: "aha", on: ["aha"] },
];

/**
 * Cinema chains. The words after one are the rest of that cinema's name: "AMC Fernwood Mills".
 * A chain whose name is also a word or a surname is `weak`: "regal costumes", "Harkins".
 */
export const CHAINS: Name<string>[] = [
  { name: "AMC", also: ["amc"] },
  { name: "Regal", also: ["regal cinemas", "regal cinema"], weak: ["regal"] },
  { name: "Cinemark", also: ["cinemark"], typos: true },
  { name: "Alamo Drafthouse", also: ["alamo drafthouse", "drafthouse"], weak: ["alamo"], typos: true },
  { name: "Odeon", also: ["odeon"] },
  { name: "Cineworld", also: ["cineworld"], typos: true },
  { name: "Vue", also: ["vue cinema", "vue cinemas"], weak: ["vue"] },
  { name: "Curzon", weak: ["curzon"] },
  { name: "Everyman", also: ["everyman cinema"], weak: ["everyman"] },
  { name: "Showcase", also: ["showcase cinemas", "showcase cinema"] },
  { name: "Landmark", also: ["landmark theatres", "landmark theaters", "landmark theatre", "landmark theater"] },
  { name: "Marcus", also: ["marcus theatres", "marcus theaters", "marcus theatre", "marcus theater"] },
  { name: "Cineplex", also: ["cineplex"] },
  { name: "Harkins", also: ["harkins theatres", "harkins theaters", "harkins theatre", "harkins theater"], weak: ["harkins"] },
  { name: "PVR", also: ["pvr"] },
  { name: "INOX", weak: ["inox"] },
  { name: "Cinépolis", also: ["cinepolis"] },
  { name: "Event Cinemas", also: ["event cinemas"] },
  { name: "Hoyts", weak: ["hoyts"] },
  { name: "Pathé", weak: ["pathe"] },
  { name: "UGC", weak: ["ugc"] },
  { name: "Kinepolis", also: ["kinepolis"] },
];

/** What kind of thing a format is. A print or an auditorium in a line is a sign that the place it names is a cinema. */
export type FormatKind = "print" | "auditorium" | "disc or tape" | "screen";

/** What the film was shown on. */
export const FORMATS: (Name<string> & { kind: FormatKind })[] = [
  { name: "70mm", kind: "print", also: ["70mm", "70 mm", "70mm print", "70mm film"] },
  { name: "35mm", kind: "print", also: ["35mm", "35 mm", "35mm print", "35mm film"] },
  { name: "16mm", kind: "print", also: ["16mm", "16 mm", "16mm print", "16mm film"] },
  { name: "DCP", kind: "print", also: ["dcp"] },
  { name: "IMAX", kind: "auditorium", also: ["imax"] },
  { name: "Dolby Cinema", kind: "auditorium", also: ["dolby cinema"] },
  { name: "4DX", kind: "auditorium", also: ["4dx"] },
  { name: "ScreenX", kind: "auditorium", also: ["screenx"] },
  { name: "3D", kind: "auditorium", also: ["3d"] },
  {
    name: "4K Blu-ray",
    kind: "disc or tape",
    also: ["4k uhd blu ray", "4k ultra hd blu ray", "ultra hd blu ray", "uhd blu ray", "4k blu ray", "4k bluray", "4k uhd", "4k ultra hd", "4k disc", "uhd"],
  },
  { name: "3D Blu-ray", kind: "disc or tape", also: ["3d blu ray", "3d bluray"] },
  { name: "Blu-ray", kind: "disc or tape", also: ["blu ray", "bluray", "blu rays", "blue ray", "blueray", "criterion blu ray", "criterion bluray"], weak: ["bd"] },
  { name: "DVD", kind: "disc or tape", also: ["dvd", "dvds"] },
  { name: "VHS", kind: "disc or tape", also: ["vhs tape", "vhs"] },
  { name: "LaserDisc", kind: "disc or tape", also: ["laserdisc", "laser disc"] },
  { name: "projector", kind: "screen", also: ["home projector"], weak: ["projector"] },
  { name: "laptop", kind: "screen", weak: ["laptop", "macbook"], after: ["on", "from", "via", "using", "with"] },
  { name: "tablet", kind: "screen", weak: ["ipad", "tablet"], after: ["on", "from", "via", "using", "with"] },
  { name: "phone", kind: "screen", weak: ["phone", "iphone"], after: ["on", "from", "via", "using", "with"] },
  { name: "TV", kind: "screen", also: ["smart tv", "big screen tv", "big screen television"], weak: ["tv", "telly", "television"], after: ["on", "via"] },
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
    also: ["at home", "stayed home", "home cinema", "home theater", "home theatre"],
    weak: ["home", "my place", "our place", "my room", "my house", "our house", "my flat", "my apartment", "my living room", "my couch", "my sofa", "my bed"],
    after: ["at", "in", "on", "from"],
  },
  {
    name: "cinema",
    also: ["in theaters", "in theatres", "in cinemas", "at the movies", "to the movies", "at the pictures", "to the pictures"],
    weak: ["cinema", "theater", "theatre", "movie theater", "movie theatre", "big screen", "cinematheque", "multiplex"],
    after: ["in", "at", "to", "on"],
  },
  {
    name: "festival",
    also: ["film festival", "london film festival", "film fest", "festival screening", "tiff", "sundance", "sxsw", "nyff", "berlinale", "tribeca", "telluride", "fantastic fest", "at cannes", "at venice"],
  },
  { name: "outdoor", also: ["outdoor screening", "outdoor cinema", "outdoor movie", "open air cinema", "open air screening", "rooftop screening", "rooftop cinema"] },
  { name: "drive-in", weak: ["drive in"] },
  { name: "plane", also: ["in flight", "inflight"], weak: ["plane", "airplane", "aeroplane", "flight", "flight home", "plane home"], after: ["on", "in"] },
  { name: "train", on: ["train", "train home"], after: ["on"] },
  { name: "bus", on: ["bus", "bus home"], after: ["on"] },
  { name: "car", also: ["in the car"] },
  { name: "hotel", weak: ["hotel", "hotel room"], after: ["in", "at"] },
  { name: "school", also: ["in class", "at school", "in film class"] },
  { name: "work", also: ["at work", "at the office"] },
];

/** The cuts a log can hold (FILM_CUTS). "Final cut" is not one of them, so it stays as written. */
export const CUTS: Name<FilmCut>[] = [
  { name: "directors", also: ["director's cut", "directors' cut", "directors cut"] },
  { name: "extended", also: ["extended cut", "extended edition", "extended editions"], weak: ["extended", "extended version"] },
  { name: "theatrical", also: ["theatrical cut", "theatrical version"], weak: ["theatrical", "theatrical release"] },
  {
    name: "restoration",
    also: ["4k restoration", "2k restoration", "new restoration", "digital restoration", "4k restored", "restored 4k", "4k remaster"],
    weak: ["restoration", "restored", "restored version", "remaster", "remastered"],
  },
];

/** Words for watching with nobody. Saying nothing about company is not one of them. */
export const ALONE: Name<"alone">[] = [{ name: "alone", also: ["by myself", "on my own", "just me"], weak: ["alone", "solo", "solo watch"] }];

const ORDINALS = (
  "second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth " +
  "seventeenth eighteenth nineteenth twentieth"
).split(" ");
/** Stands for any number from 2nd up in a spelling, so there is no last one: "2nd", "11th", "103rd". */
export const NTH = "#nth";

/** Words for a film seen before. */
export const AGAIN: Name<"again">[] = [
  {
    name: "again",
    also: [
      ...["rewatch", "rewatched", "rewatching", "re watch", "re watched", "re watching"],
      ...[NTH, ...ORDINALS].flatMap((nth) => ["time", "time watching", "time seeing it", "viewing", "watch", "rewatch"].map((what) => `${nth} ${what}`)),
    ],
    weak: ["again"],
  },
];

/**
 * Set phrases that hold one of the words above and mean something else. They are found first, and keep their words
 * from being read as anything.
 */
export const OTHER_PHRASES = [
  ...["home alone", "double time", "long time", "prime time", "prime minister", "home movie", "home movies", "home video"],
  ...["home run", "youtube tv", "home town", "phone home", "on my own terms", "final cut", "work phone call", "fourth wall", "once again", "then again", "again and again"],
];

/** One spelling, ready to be looked for word by word. */
export type Spelling = { kind: Kind; name: string; words: string[]; weak: boolean; onlyOn: boolean; typos: boolean; after: string[] };

function spellingsOf(kind: Kind, names: Name<string>[]): Spelling[] {
  return names.flatMap(({ name, also = [], weak = [], on = [], typos = false, after = AFTER[kind] }) => {
    const all = (list: string[], how: { weak: boolean; onlyOn: boolean }) =>
      list.map((text): Spelling => ({ kind, name, words: text.split(" "), typos: typos && !how.weak, after, ...how }));
    return [...all(also, { weak: false, onlyOn: false }), ...all(weak, { weak: true, onlyOn: false }), ...all(on, { weak: true, onlyOn: true })];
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

import {
  FILM_CUTS,
  HOW_WATCHED,
  LOG_DETAILS_LINE_MAX_CHARS,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  type FilmCut,
  type HowWatched,
} from "@/lib/config";

// The details line of a log: where and how a person watched a film, in their own words.
// "on 35mm at the Prism with Maya, director's cut".
//
// The line is kept exactly as written (logs.details_line). This file sorts what it can of the line into the
// columns a log already has, so the profile and taste can still use them:
//
//   known phrases          how_watched and cut   "on 35mm", "at home", "director's cut"
//   "with ..."             watched_with          only the writer ever sees it
//   "at ..."               place
//   "rewatch", "again"     rewatch
//   everything else        version_note          kept as written: "Netflix", "IMAX", "live score"
//
// It is plain phrase matching. Nothing here guesses with a model, reads a clock or the network, or remembers
// anything. The server sorts the line when a log is saved, and the log window runs the same function to show
// what it understood before that.
//
// THE RULE WHEN UNSURE: leave it unsorted. A word that could mean something else stays in the version note,
// where the person can move it. So "extended family visit" is not the extended cut, and "home alone" is not
// "at home". The one exception is "with ...": who someone was with is private and the version note is not, so
// what follows "with" goes to the private column unless it is plainly not a person ("with subtitles").

/** The three columns that hold a person's own words. A part of the line can be moved from one to another. */
export const DETAIL_SLOTS = ["versionNote", "where", "watchedWith"] as const;
export type DetailSlot = (typeof DETAIL_SLOTS)[number];

/** The longest each of those columns can be. */
const SLOT_MAX: Record<DetailSlot, number> = {
  versionNote: LOG_VERSION_NOTE_MAX_CHARS,
  where: LOG_WHERE_MAX_CHARS,
  watchedWith: LOG_WATCHED_WITH_MAX_CHARS,
};

/**
 * What a person corrected by hand in the log window, after seeing what was understood. Every part is optional.
 * - `howWatched` and `cut`: another choice, or null for "the line does not say this at all".
 * - `rewatch`: false for "this is not a rewatch".
 * - `moved`: a part of the line, by its words, and the column it belongs in.
 */
export type DetailsFix = {
  howWatched?: HowWatched | null;
  cut?: FilmCut | null;
  rewatch?: false;
  moved?: { text: string; to: DetailSlot }[];
};

/** The columns of a log that the line is sorted into. A written column is "" when the line has nothing for it. */
export type SortedDetails = {
  howWatched: HowWatched | null;
  cut: FilmCut | null;
  versionNote: string;
  where: string;
  watchedWith: string;
  rewatch: boolean;
};

/** One part of the line that is kept in the person's own words, and the column it was sorted into. */
export type DetailPiece = { text: string; slot: DetailSlot };

export type DetailsReading = {
  sorted: SortedDetails;
  /** The written parts in the order they are shown: version note, where, who with. */
  pieces: DetailPiece[];
  /** True when a correction does not fit the line: it names a part that is not there, or changes a guess that was never made. */
  stale: boolean;
};

type Known = {
  find: RegExp;
  how?: HowWatched;
  cut?: FilmCut;
  rewatch?: true;
  /** The words in the pattern's group stay in the version note as well: "Blu-ray", "IMAX", "4K restoration". */
  keep?: true;
  /**
   * For a word that often means something else. "both": it counts only when it starts its phrase and nothing
   * but a joining word follows it. "after": only the second half of that.
   */
  alone?: "both" | "after";
};

// Earlier patterns win where two overlap, so the exact phrase comes before the bare word.
const KNOWN: Known[] = [
  { find: /\b(?:on |in )?70\s?mm(?: print| film)?\b/gi, how: "70mm" },
  { find: /\b(?:on |in )?35\s?mm(?: print| film)?\b/gi, how: "35mm" },
  { find: /\b(?:on )?(?:a )?((?:4k |uhd |ultra hd )*(?:blu-?ray|blu ray|dvd|vhs|laserdisc))\b/gi, how: "disc", keep: true },
  { find: /\b(?:on )?(?:a )?disc\b/gi, how: "disc" },
  { find: /\b(?:in|at) (?:a|the) (?:cinemas?|theatre|theater|pictures|movies)\b/gi, how: "cinema" },
  { find: /\b(?:on )?(?:a |the )?big screen\b/gi, how: "cinema" },
  { find: /\b(?:in |on )?(imax)\b/gi, how: "cinema", keep: true },
  { find: /\b(?:cinema|theatre|theater)\b/gi, how: "cinema", alone: "both" },
  { find: /\bat home\b/gi, how: "home" },
  { find: /\bhome\b/gi, how: "home", alone: "both" },
  { find: /\bdirector'?s'? cut\b/gi, cut: "directors" },
  { find: /\bextended (?:cut|edition|version)\b/gi, cut: "extended" },
  { find: /\bextended\b/gi, cut: "extended", alone: "both" },
  { find: /\btheatrical (?:cut|version|release)\b/gi, cut: "theatrical" },
  { find: /\btheatrical\b/gi, cut: "theatrical", alone: "both" },
  { find: /\b((?:[248]k |new |digital )(?:restoration|restored|remaster(?:ed)?))\b/gi, cut: "restoration", keep: true },
  { find: /\b(?:restoration|restored|remaster(?:ed)?)\b/gi, cut: "restoration", alone: "both" },
  { find: /\bre-?watch(?:ed)?\b/gi, rewatch: true },
  { find: /\b(?:for the )?(?:second|third|fourth|fifth|2nd|3rd|4th|5th) time\b/gi, rewatch: true },
  { find: /\bagain\b/gi, rewatch: true, alone: "after" },
];

/** When a line names two ways of watching, the more exact one is saved. */
const HOW_RANK: HowWatched[] = ["70mm", "35mm", "disc", "cinema", "home"];

/** A word that starts its phrase: nothing before it, or only a joining word. */
const LEADS = /(?:^|[,;.(&]|\b(?:at|in|on|the|a|and|it|saw|seen|watched|was|stayed|from))\s*$/i;
/** A word that ends its phrase: nothing after it, or only a joining word. */
const ENDS = /^\s*(?:$|[,;.)&@]|(?:with|at|on|in|and|again|re-?watch(?:ed)?)\b)/i;

/** Where "with ..." and "at ..." stop: the next comma, or the next phrase that starts something else. */
const WITH = /\bwith\s+(.+?)(?=\s+(?:at|on|in|again|for the)\b|\s+re-?watch|\s*@|\s*[,;]|\s*$)/gi;
const AT = /(?:\bat\s+|@\s*)(.+?)(?=\s+(?:with|on|again|for the)\b|\s+in\s+(?:\d|imax)|\s+re-?watch|\s*[,;]|\s*$)/gi;

/** What follows "with" and is plainly not a person: "with subtitles", "with a live score". Kept narrow on purpose. */
const NOT_A_PERSON =
  /^(?:(?:a|an|the|no|live|new|original|closed|audio|english|french|spanish|german|italian|japanese|korean|hindi|director'?s)\s+){0,2}(?:subtitles?|subs|captions?|commentary|intermission|interval|q ?& ?a|intro(?:duction)?|score|orchestra|accompaniment|music|dub|dubbing|description|headphones|sound)\b/i;
/** What follows "at" and is not a place: a time, or a way of watching that has its own phrase. */
const NOT_A_PLACE =
  /^(?:\d|midnight|noon|night|dawn|dusk|last|least|all\b|first|once|home\b|(?:a|the) (?:cinemas?|theatre|theater|pictures|movies)$|the (?:weekend|end|time|moment|same time)\b|christmas|easter)/i;
/** A place with one of these words in its name is a cinema, when the line does not say how it was watched. */
const CINEMA_WORD = /\b(?:cinemas?|theatres?|theaters?|picturehouse|multiplex|imax|drive-in)\b/i;

/** Words left over at the start of a part once a phrase is taken out of it: "saw it", "watched this on". */
const LEADING_FILLER = /^(?:(?:(?:i|we)\s+)?(?:saw|seen|watched|caught)(?:\s+(?:it|this|that))?|and|&|on)(?:\s+|$)/i;
/** A joining word left dangling at the end of a part. */
const TRAILING_FILLER = /\s+(?:and|&|on|in|at|with)$/i;
/** A part with nothing in it but such words says nothing. */
const ONLY_FILLER = /^(?:(?:i|we|saw|seen|watched|caught|it|this|that|was|stayed|and|&|on|in|at|the|a|with|then|also)\s*)+$/i;

/** One part of the leftover words, tidied. "" when nothing is left of it. */
function tidyPiece(piece: string): string {
  let tidy = piece.trim().replace(/[.\s]+$/, "");
  while (LEADING_FILLER.test(tidy)) tidy = tidy.replace(LEADING_FILLER, "");
  while (TRAILING_FILLER.test(tidy)) tidy = tidy.replace(TRAILING_FILLER, "");
  return ONLY_FILLER.test(tidy) ? "" : tidy;
}

type Span = { start: number; end: number; keep?: string };

type Plain = { howWatched: HowWatched | null; cut: FilmCut | null; rewatch: boolean; pieces: DetailPiece[] };

/** Which kinds of guess to leave out, because the person said the line does not mean them. */
type Skip = { how?: boolean; cut?: boolean; rewatch?: boolean };

/** The line sorted by the rules at the top of this file, before any moving by hand. */
function sortPlain(line: string, skip: Skip): Plain {
  // Matched on straight apostrophes, and cut from the line as written. Both are the same length.
  const text = line.replace(/[’‘]/g, "'");
  const spans: Span[] = [];
  const isFree = (start: number, end: number) => !spans.some((span) => start < span.end && end > span.start);
  let watchedWith = "";
  let withFound = false;
  let where = "";

  // 1. "with Maya". Longer than its column holds, it is left out of the columns, and never put in the public note.
  for (const match of text.matchAll(WITH)) {
    if (withFound || NOT_A_PERSON.test(match[1])) continue;
    const end = match.index + match[0].length;
    const words = line.slice(end - match[1].length, end).replace(/[.\s]+$/, "");
    if (!words) continue;
    withFound = true;
    if (words.length <= SLOT_MAX.watchedWith) watchedWith = words;
    spans.push({ start: match.index, end });
  }
  // 2. "at the Prism".
  for (const match of text.matchAll(AT)) {
    const end = match.index + match[0].length;
    const words = line.slice(end - match[1].length, end).replace(/[.\s]+$/, "");
    if (where || !words || words.length > SLOT_MAX.where || NOT_A_PLACE.test(match[1]) || !isFree(match.index, end)) continue;
    where = words;
    spans.push({ start: match.index, end });
  }
  // 3. Known phrases, anywhere else.
  const hows: HowWatched[] = [];
  let cut: FilmCut | null = null;
  let rewatch = false;
  for (const known of KNOWN) {
    if ((known.how && skip.how) || (known.cut && skip.cut) || (known.rewatch && skip.rewatch)) continue;
    for (const match of text.matchAll(known.find)) {
      const start = match.index;
      const end = start + match[0].length;
      if (!isFree(start, end)) continue;
      if (known.alone && !ENDS.test(text.slice(end))) continue;
      if (known.alone === "both" && !LEADS.test(text.slice(0, start))) continue;
      spans.push({ start, end, ...(known.keep && { keep: line.slice(end - match[1].length, end) }) });
      if (known.how) hows.push(known.how);
      else if (known.cut) cut ??= known.cut;
      else rewatch = true;
    }
  }
  let howWatched = HOW_RANK.find((id) => hows.includes(id)) ?? null;
  if (!howWatched && !skip.how && CINEMA_WORD.test(where)) howWatched = "cinema";

  // 4. Everything not taken is kept as written, a part for each stretch between commas.
  spans.sort((a, b) => a.start - b.start);
  const notes: string[] = [];
  const keepRest = (rest: string) => notes.push(...rest.split(/[,;]/).map(tidyPiece).filter(Boolean));
  let at = 0;
  for (const span of spans) {
    keepRest(line.slice(at, span.start));
    if (span.keep) notes.push(span.keep);
    at = span.end;
  }
  keepRest(line.slice(at));

  const pieces: DetailPiece[] = notes.map((note) => ({ text: note, slot: "versionNote" }));
  if (where) pieces.push({ text: where, slot: "where" });
  if (watchedWith) pieces.push({ text: watchedWith, slot: "watchedWith" });
  return { howWatched, cut, rewatch, pieces };
}

/** The parts of one column as the column holds them: joined with commas, and only as many as fit. */
function joined(pieces: DetailPiece[], slot: DetailSlot): string {
  let all = "";
  for (const piece of pieces) {
    if (piece.slot !== slot) continue;
    const next = all ? `${all}, ${piece.text}` : piece.text;
    if (next.length <= SLOT_MAX[slot]) all = next;
  }
  return all;
}

/**
 * Reads the details line: the columns it sorts into, its written parts one by one, and whether the corrections
 * still fit it. A correction that does not fit is left out of the reading and reported as `stale`.
 */
export function readDetails(line: string, fix: DetailsFix = {}): DetailsReading {
  const asWritten = sortPlain(line, {});
  // "Not how I watched it" reads the line again without looking for a way of watching, so the words it had
  // taken ("home") go back among the written parts.
  const plain = sortPlain(line, { how: fix.howWatched === null, cut: fix.cut === null, rewatch: fix.rewatch === false });
  let stale = false;

  // A guess can only be corrected where one was made.
  if (fix.howWatched !== undefined && asWritten.howWatched === null) stale = true;
  else if (fix.howWatched) plain.howWatched = fix.howWatched;
  if (fix.cut !== undefined && asWritten.cut === null) stale = true;
  else if (fix.cut) plain.cut = fix.cut;
  if (fix.rewatch === false && !asWritten.rewatch) stale = true;

  // A part is moved by its words. Each correction moves one part that has not been moved yet.
  const moved = new Set<DetailPiece>();
  for (const move of fix.moved ?? []) {
    const piece = plain.pieces.find((one) => !moved.has(one) && one.text === move.text && one.slot !== move.to);
    if (!piece) {
      stale = true;
      continue;
    }
    piece.slot = move.to;
    moved.add(piece);
  }

  const pieces = DETAIL_SLOTS.flatMap((slot) => plain.pieces.filter((piece) => piece.slot === slot));
  return {
    sorted: {
      howWatched: plain.howWatched,
      cut: plain.cut,
      versionNote: joined(pieces, "versionNote"),
      where: joined(pieces, "where"),
      watchedWith: joined(pieces, "watchedWith"),
      rewatch: plain.rewatch,
    },
    pieces,
    stale,
  };
}

/** The columns a details line sorts into. */
export function sortDetails(line: string, fix?: DetailsFix): SortedDetails {
  return readDetails(line, fix).sorted;
}

/** The corrections that still fit the line. The log window keeps only these as the person types on. */
export function fittingFix(line: string, fix: DetailsFix): DetailsFix {
  const fits = (one: DetailsFix) => !readDetails(line, one).stale;
  const kept: DetailsFix = {};
  if (fix.howWatched !== undefined && fits({ howWatched: fix.howWatched })) kept.howWatched = fix.howWatched;
  if (fix.cut !== undefined && fits({ cut: fix.cut })) kept.cut = fix.cut;
  if (fix.rewatch === false && fits({ rewatch: false })) kept.rewatch = false;
  // A move is checked with the guesses already corrected, because taking a guess away changes the written parts.
  const moves: NonNullable<DetailsFix["moved"]> = [];
  for (const move of fix.moved ?? []) {
    if (fits({ ...kept, moved: [...moves, move] })) moves.push(move);
  }
  if (moves.length > 0) kept.moved = moves;
  return kept;
}

/** The corrections with one written part moved to another column. Moving it back where it was sorted takes the correction away. */
export function withMove(line: string, fix: DetailsFix, text: string, to: DetailSlot): DetailsFix {
  const { moved = [], ...guesses } = fix;
  const index = moved.findIndex((move) => move.text === text);
  const rest = index === -1 ? moved : moved.filter((move, at) => at !== index);
  const next = { ...guesses, ...(rest.length > 0 && { moved: rest }) };
  // Without this move, is the part already where it should go?
  const already = readDetails(line, next).pieces.some((piece) => piece.text === text && piece.slot === to);
  return already ? next : { ...next, moved: [...rest, { text, to }] };
}

/** The words for one way of watching and one cut inside a line. Each is a phrase the sorter reads back as the same id. */
const HOW_WORDS: Record<HowWatched, string> = { cinema: "in a cinema", "35mm": "on 35mm", "70mm": "on 70mm", home: "at home", disc: "on disc" };
const CUT_WORDS: Record<FilmCut, string> = {
  theatrical: "theatrical cut",
  directors: "director’s cut",
  extended: "extended cut",
  restoration: "restoration",
};

/** The columns of a log that a line can be built from. */
export type DetailColumns = {
  howWatched?: HowWatched | null;
  cut?: FilmCut | null;
  versionNote?: string | null;
  where?: string | null;
  watchedWith?: string | null;
  rewatch?: boolean;
};

/**
 * A details line built from a log's columns, for a log that has none of its own: one from a file, or one made
 * before the line existed. "on 35mm, director’s cut, 4K restoration, at the Prism, with Maya, rewatch".
 * "" when the log has no details. A part that would take the line past its limit is left out.
 *
 * Sorting the line again gives the same columns back for ordinary details. It can differ where the person's own
 * words read as something else: a place with a comma in it, or a note that says "at home".
 */
export function detailsLineFrom(log: DetailColumns): string {
  const parts = [
    log.howWatched ? HOW_WORDS[log.howWatched] : "",
    log.cut ? CUT_WORDS[log.cut] : "",
    log.versionNote?.trim() ?? "",
    log.where?.trim() ? `at ${log.where.trim()}` : "",
    log.watchedWith?.trim() ? `with ${log.watchedWith.trim()}` : "",
    log.rewatch ? "rewatch" : "",
  ];
  let line = "";
  for (const part of parts.filter(Boolean)) {
    const next = line ? `${line}, ${part}` : part;
    if (next.length <= LOG_DETAILS_LINE_MAX_CHARS) line = next;
  }
  return line;
}

/** The line to start from when a log is edited: its own words, or one built from its columns when it has none. */
export function detailsLineOf(log: DetailColumns & { detailsLine?: string | null }): string {
  return log.detailsLine?.trim() || detailsLineFrom(log);
}

/** One thing the log window shows it understood. Pressing it opens the choices for changing it. */
export type DetailPart =
  | { kind: "howWatched"; id: HowWatched; words: string }
  | { kind: "cut"; id: FilmCut; words: string }
  | { kind: "piece"; slot: DetailSlot; text: string; words: string }
  | { kind: "rewatch"; words: string };

const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** What each column is called in the menu that moves a written part. */
export const SLOT_NAMES: Record<DetailSlot, string> = { versionNote: "Version note", where: "Where", watchedWith: "Who with" };

/**
 * What was understood, as the parts the log window shows, in the order a saved log lists them.
 * `words` is what is drawn: "on 35mm", "at the Prism", "with Maya".
 */
export function detailParts(reading: DetailsReading): DetailPart[] {
  const { sorted, pieces } = reading;
  const parts: DetailPart[] = [];
  const how = HOW_WATCHED.find((option) => option.id === sorted.howWatched);
  const cut = FILM_CUTS.find((option) => option.id === sorted.cut);
  if (how) parts.push({ kind: "howWatched", id: how.id, words: lowerFirst(how.label) });
  if (cut) parts.push({ kind: "cut", id: cut.id, words: lowerFirst(cut.label) });
  for (const { text, slot } of pieces) {
    const words = slot === "where" ? `at ${text}` : slot === "watchedWith" ? `with ${text}` : text;
    parts.push({ kind: "piece", slot, text, words });
  }
  if (sorted.rewatch) parts.push({ kind: "rewatch", words: "rewatch" });
  return parts;
}

/** A phrase offered under the line. Pressing it writes `write` into the line. Never a required choice. */
export type Suggestion = { label: string; write: string; comma?: true; replaces?: number };

/** Every phrase that can be offered, with what it would add. A comma goes before a cut and before "rewatch". */
const PHRASES: (Suggestion & { adds: "howWatched" | "cut" | "rewatch" })[] = [
  { label: "in a cinema", write: "in a cinema", adds: "howWatched" },
  { label: "at home", write: "at home", adds: "howWatched" },
  { label: "on 35mm", write: "on 35mm", adds: "howWatched" },
  { label: "on 70mm", write: "on 70mm", adds: "howWatched" },
  { label: "on disc", write: "on disc", adds: "howWatched" },
  { label: "director’s cut", write: "director’s cut", adds: "cut", comma: true },
  { label: "extended cut", write: "extended cut", adds: "cut", comma: true },
  { label: "theatrical cut", write: "theatrical cut", adds: "cut", comma: true },
  { label: "restoration", write: "restoration", adds: "cut", comma: true },
  { label: "rewatch", write: "rewatch", adds: "rewatch", comma: true },
];

/** The fewest letters of a phrase that must be typed before it is offered as the way to finish them. */
const FINISH_FROM = 2;
/** The most phrases offered at once. */
const SUGGESTIONS_MOST = 6;

/** The phrases that would finish what is being typed at the end of the line: "at the Prism on 3" gives "on 35mm". */
function finishing(line: string): Suggestion[] {
  const typed = line.replace(/[’‘]/g, "'").toLowerCase();
  const found: Suggestion[] = [];
  for (const phrase of PHRASES) {
    const words = phrase.write.replace(/’/g, "'");
    for (let length = Math.min(words.length - 1, typed.length); length >= FINISH_FROM; length--) {
      const startsPhrase = length === typed.length || /[\s,;]/.test(typed[typed.length - length - 1]);
      if (typed.endsWith(words.slice(0, length)) && startsPhrase) {
        found.push({ label: phrase.label, write: phrase.write, ...(phrase.comma && { comma: true }), replaces: length });
        break;
      }
    }
  }
  return found;
}

/**
 * A few phrases to offer under the line: the ones that finish what is being typed, or else the common ones the
 * line does not say yet, and "at …" and "with …" to start a place or a person. None is from the person's own
 * earlier logs.
 */
export function suggestionsFor(line: string, sorted: SortedDetails): Suggestion[] {
  const finishes = finishing(line);
  if (finishes.length > 0) return finishes.slice(0, SUGGESTIONS_MOST);

  const offered: Suggestion[] = [];
  if (!sorted.howWatched) offered.push(...PHRASES.filter((phrase) => ["in a cinema", "at home", "on 35mm"].includes(phrase.label)));
  if (!sorted.cut) offered.push(...PHRASES.filter((phrase) => phrase.label === "director’s cut"));
  if (!sorted.where && sorted.howWatched !== "home") offered.push({ label: "at …", write: "at " });
  if (!sorted.watchedWith) offered.push({ label: "with …", write: "with " });
  return offered.map(({ label, write, comma }) => ({ label, write, ...(comma && { comma }) }));
}

/** The line once a suggestion is pressed: the phrase written at its end, in place of the letters it finishes. */
export function withSuggestion(line: string, suggestion: Suggestion): string {
  const before = line.slice(0, line.length - (suggestion.replaces ?? 0)).replace(/[\s,]+$/, "");
  if (!before) return suggestion.write;
  return `${before}${suggestion.comma ? ", " : " "}${suggestion.write}`.slice(0, LOG_DETAILS_LINE_MAX_CHARS);
}

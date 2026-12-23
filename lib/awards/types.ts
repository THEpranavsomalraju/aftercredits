// The shapes the awards code passes around. See merge.ts for how two sources become one list.

/** Where we read an award. Wikidata's facts are in the public domain. Wikipedia's text is CC BY-SA 4.0. */
export type AwardSource = "wikidata" | "wikipedia";

/**
 * One award as one source tells it, before the sources are merged.
 * A source may leave out the year or the people. merge.ts decides whether what is left is enough to show.
 */
export type SourceAward = {
  /** The name we print, from lib/awards/catalogue.ts: "Academy Award for Best Actress". */
  name: string;
  /** True for a win, false for a nomination. */
  won: boolean;
  /** The year of the ceremony, when the source gives the day or the month it was held. */
  year?: number;
  /**
   * A year the source gives with no day or month. For a ceremony held early in the year after the film
   * came out, a source that knows only a year sometimes means the film's year. Only Wikidata has these.
   */
  roughYear?: number;
  /** Who it went to, for an award given to a person. Empty for a film's own award. */
  people: string[];
};

/** One award we are sure enough of to show. */
export type SourcedAward = {
  name: string;
  won: boolean;
  /** The year of the ceremony. Missing when no source gives one we can trust. */
  year?: number;
  /** Empty for a film's own award. Never empty for an award given to a person. */
  people: string[];
  /** Every source that told us of this award with this result, for the credit line. */
  sources: AwardSource[];
};

/** A page we must credit and link to, because something shown came from it. */
export type SourceCredit = {
  source: AwardSource;
  /** What the link says: "Wikidata", or the Wikipedia article's title. */
  title: string;
  url: string;
};

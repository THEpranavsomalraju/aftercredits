// Every product number lives here so the team can tune it in one place.
// These are starting guesses. Change them here, never inline.

/** The app name. Change it here and it changes everywhere. */
export const APP_NAME = "Halation";

/** A review needs this many characters (after trimming) to be published. */
export const REVIEW_MIN_CHARS = 200;

/** The longest review a person can save. */
export const REVIEW_MAX_CHARS = 10_000;

/** Ratings run from 0.5 to 5 in half steps, the same as Letterboxd. */
export const RATING_MIN = 0.5;
export const RATING_MAX = 5;
export const RATING_STEP = 0.5;

/**
 * How many reviewed ratings a film needs before the Everyone score shows.
 * Low for the beta because there are few users. The long-term plan is 10.
 */
export const EVERYONE_MIN_RATINGS = 3;

/** Fallback accent when a poster has no usable color. */
export const DEFAULT_ACCENT = "#f78fb3";

/** The shortest password a person can sign up with. */
export const PASSWORD_MIN_CHARS = 8;

/** Letterboxd import limits. They protect the server from huge or hostile files. */
export const IMPORT_MAX_ZIP_BYTES = 20 * 1024 * 1024;
export const IMPORT_MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;
export const IMPORT_MAX_ROWS_PER_FILE = 100_000;

/** How many films the Films page shows before "Show more". */
export const FILMS_PAGE_SIZE = 24;

/** The longest search a person can type on the Films page. */
export const SEARCH_MAX_CHARS = 100;

/** A rating this high or higher counts as "loved" on the home page. */
export const LOVED_MIN_RATING = 4;

/** How many films the home page carousel holds. */
export const HOME_CAROUSEL_SIZE = 7;

/** How many reviews the home page shows. */
export const HOME_REVIEWS_SHOWN = 4;

/** The most reviews one person can have on the home page, so no single account fills it. */
export const HOME_REVIEWS_PER_PERSON = 2;

/** Discussion threads are version two. Everything about them stays hidden while this is false. */
export const DISCUSSION_ENABLED = false;

/** How many films the "More like this" row on a film page holds. */
export const MORE_LIKE_THIS_COUNT = 3;

/** How many films the log window offers at once while a person searches. */
export const LOG_PICK_COUNT = 12;

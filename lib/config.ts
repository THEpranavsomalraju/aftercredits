// Every product number lives here so the team can tune it in one place.
// These are starting guesses. Change them here, never inline.

/** The app name. Change it here and it changes everywhere. */
export const APP_NAME = "Halation";

/** A review needs this many characters (after trimming) to be published. */
export const REVIEW_MIN_CHARS = 200;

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

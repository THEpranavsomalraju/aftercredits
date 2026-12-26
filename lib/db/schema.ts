import { sql } from "drizzle-orm";
import { boolean, customType, date, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";

// The tables as the app's queries see them: their columns and indexes. The tables themselves are made by the SQL in
// db/migrations, which also has the foreign keys and the checks. Change this file by hand after a migration.
// schema.test.ts compares the two, and "npm run check" fails until they agree.

const moment = (name: string) => timestamp(name, { withTimezone: true, mode: "string" });

export const profiles = pgTable(
  "profiles",
  {
    id: uuid().primaryKey(),
    username: text(),
    displayName: text("display_name"),
    about: text(),
    avatarUrl: text("avatar_url"),
    createdAt: moment("created_at").defaultNow().notNull(),
    pronouns: text(),
    link: text(),
    showCounts: boolean("show_counts").default(true).notNull(),
    hiddenFromVisitors: boolean("hidden_from_visitors").default(false).notNull(),
  },
  (table) => [uniqueIndex("profiles_username_key").on(sql`lower(${table.username})`)],
);

/** A column of bytes. The two database drivers hand them back as different kinds of byte array, and both are one of these. */
const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "bytea" });

/** A person's profile picture (#371): the one square WebP file the server made. See db/migrations/00014_profile_pictures.sql. */
export const profilePictures = pgTable("profile_pictures", {
  personId: uuid("person_id").primaryKey(),
  image: bytes().notNull(),
  version: text().notNull(),
  updatedAt: moment("updated_at").defaultNow().notNull(),
});

export const invites = pgTable(
  "invites",
  {
    code: text().primaryKey(),
    createdBy: uuid("created_by"),
    usedBy: uuid("used_by"),
    usedAt: moment("used_at"),
    expiresAt: moment("expires_at"),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [index("invites_created_by_idx").on(table.createdBy), index("invites_used_by_idx").on(table.usedBy)],
);

export const films = pgTable("films", {
  id: uuid().defaultRandom().primaryKey(),
  tmdbId: integer("tmdb_id").unique("films_tmdb_id_key"),
  title: text().notNull(),
  originalTitle: text("original_title"),
  year: integer(),
  releaseDate: date("release_date"),
  runtime: integer(),
  synopsis: text(),
  language: text(),
  countries: text().array().default([]).notNull(),
  posterPath: text("poster_path"),
  backdropPath: text("backdrop_path"),
  accentHex: text("accent_hex"),
  facts: jsonb().default({}).notNull(),
  updatedAt: moment("updated_at").defaultNow().notNull(),
});

export const filmGenres = pgTable(
  "film_genres",
  {
    filmId: uuid("film_id").notNull(),
    genre: text().notNull(),
    position: integer().notNull(),
  },
  (table) => [
    primaryKey({ name: "film_genres_pkey", columns: [table.filmId, table.genre] }),
    unique("film_genres_position_key").on(table.filmId, table.position),
    index("film_genres_genre_idx").on(table.genre),
  ],
);

export const peopleCredits = pgTable(
  "people_credits",
  {
    filmId: uuid("film_id").notNull(),
    role: text().notNull(),
    position: integer().notNull(),
    name: text().notNull(),
    tmdbPersonId: integer("tmdb_person_id"),
  },
  (table) => [
    primaryKey({ name: "people_credits_pkey", columns: [table.filmId, table.role, table.position] }),
    index("people_credits_tmdb_person_id_idx").on(table.tmdbPersonId),
  ],
);

// One row is one viewing: its date, rating, review, details and privacy. A film watched twice has two rows.
export const logs = pgTable(
  "logs",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    filmId: uuid("film_id").notNull(),
    watchedOn: date("watched_on"),
    rewatch: boolean().default(false).notNull(),
    rating: numeric(),
    review: text().default("").notNull(),
    reviewPrivate: boolean("review_private").default(false).notNull(),
    spoilers: boolean().default(false).notNull(),
    reviewRemovedAt: moment("review_removed_at"),
    howWatched: text("how_watched"),
    cut: text(),
    versionNote: text("version_note"),
    place: text(),
    watchedWith: text("watched_with"),
    // Where and how they watched it, as they wrote it. Never shown to anyone but the author. See lib/logs/details.ts.
    detailsLine: text("details_line"),
    didNotFinish: boolean("did_not_finish").default(false).notNull(),
    onlyMe: boolean("only_me").default(false).notNull(),
    tags: text().array().default([]).notNull(),
    importId: uuid("import_id"),
    createdAt: moment("created_at").defaultNow().notNull(),
    receivedAt: moment("received_at").defaultNow().notNull(),
    updatedAt: moment("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("logs_user_id_id_idx").on(table.userId, table.id),
    index("logs_user_id_film_id_idx").on(table.userId, table.filmId),
    index("logs_film_id_idx").on(table.filmId),
    index("logs_import_id_idx").on(table.importId),
  ],
);

// Want to watch: one row is one film a person saved to watch later. Only that person reads it.
export const savedFilms = pgTable(
  "saved_films",
  {
    userId: uuid("user_id").notNull(),
    filmId: uuid("film_id").notNull(),
    savedAt: moment("saved_at").defaultNow().notNull(),
  },
  (table) => [primaryKey({ name: "saved_films_pkey", columns: [table.userId, table.filmId] })],
);

// A person's own lists of films. Only theirs to read while only_me is true.
export const lists = pgTable(
  "lists",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    name: text().notNull(),
    description: text().default("").notNull(),
    ranked: boolean().default(false).notNull(),
    onlyMe: boolean("only_me").default(true).notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
    updatedAt: moment("updated_at").defaultNow().notNull(),
  },
  (table) => [index("lists_user_id_idx").on(table.userId)],
);

// The films in a list. position counts from 0 and gives the order.
export const listFilms = pgTable(
  "list_films",
  {
    listId: uuid("list_id").notNull(),
    filmId: uuid("film_id").notNull(),
    position: integer().notNull(),
    note: text().default("").notNull(),
    addedAt: moment("added_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: "list_films_pkey", columns: [table.listId, table.filmId] }),
    unique("list_films_position_key").on(table.listId, table.position),
  ],
);

// The films at the top of a profile. position counts from 0 and gives the order.
export const favourites = pgTable(
  "favourites",
  {
    userId: uuid("user_id").notNull(),
    filmId: uuid("film_id").notNull(),
    position: integer().notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: "favourites_pkey", columns: [table.userId, table.filmId] }),
    unique("favourites_position_key").on(table.userId, table.position),
  ],
);

// Two films a person programmes together, with one line on why. position counts from 0 and gives the order.
export const doubleBills = pgTable(
  "double_bills",
  {
    userId: uuid("user_id").notNull(),
    id: uuid().notNull(),
    firstFilmId: uuid("first_film_id").notNull(),
    secondFilmId: uuid("second_film_id").notNull(),
    line: text().notNull(),
    position: integer().notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: "double_bills_pkey", columns: [table.userId, table.id] }),
    unique("double_bills_position_key").on(table.userId, table.position),
    // The same two films once, whichever plays first. Written as Postgres prints it, for schema.test.ts.
    uniqueIndex("double_bills_pair_key").on(table.userId, sql.raw("LEAST(first_film_id, second_film_id)"), sql.raw("GREATEST(first_film_id, second_film_id)")),
  ],
);

// The record: a person's call on a film and the site's guess, beside the rating they then gave. Only theirs to read.
export const recordEntries = pgTable(
  "record_entries",
  {
    userId: uuid("user_id").notNull(),
    filmId: uuid("film_id").notNull(),
    siteGuess: numeric("site_guess"),
    siteUsual: numeric("site_usual"),
    siteUsualFrom: text("site_usual_from"),
    mine: numeric(),
    madeAt: moment("made_at").defaultNow().notNull(),
    settledRating: numeric("settled_rating"),
    settledAt: moment("settled_at"),
  },
  (table) => [primaryKey({ name: "record_entries_pkey", columns: [table.userId, table.filmId] })],
);

export const follows = pgTable(
  "follows",
  {
    followerId: uuid("follower_id").notNull(),
    followeeId: uuid("followee_id").notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: "follows_pkey", columns: [table.followerId, table.followeeId] }),
    index("follows_followee_id_idx").on(table.followeeId),
  ],
);

export const blocks = pgTable(
  "blocks",
  {
    blockerId: uuid("blocker_id").notNull(),
    blockedId: uuid("blocked_id").notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: "blocks_pkey", columns: [table.blockerId, table.blockedId] }),
    index("blocks_blocked_id_idx").on(table.blockedId),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid().defaultRandom().primaryKey(),
    reporterId: uuid("reporter_id"),
    targetType: text("target_type").notNull(),
    targetId: uuid("target_id").notNull(),
    reason: text().notNull(),
    status: text().default("open").notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("reports_reporter_id_idx").on(table.reporterId),
    index("reports_status_created_at_idx").on(table.status, table.createdAt),
  ],
);

export const imports = pgTable(
  "imports",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    status: text().default("waiting").notNull(),
    total: integer().default(0).notNull(),
    matched: integer().default(0).notNull(),
    unmatched: integer().default(0).notNull(),
    error: text(),
    createdAt: moment("created_at").defaultNow().notNull(),
    // What the import added besides its logs (ImportRecord in lib/import/trail.ts). The person's own: read it for nobody else.
    record: jsonb(),
  },
  (table) => [index("imports_user_id_idx").on(table.userId)],
);

// The counts behind the rate limits (lib/limits). `key` is a keyed hash of a person's id or a network address, never either as it is.
export const rateLimits = pgTable(
  "rate_limits",
  {
    name: text().notNull(),
    key: text().notNull(),
    count: integer().notNull(),
    expiresAt: moment("expires_at").notNull(),
  },
  (table) => [primaryKey({ name: "rate_limits_pkey", columns: [table.name, table.key] }), index("rate_limits_expires_at_idx").on(table.expiresAt)],
);

// What the review check found in a public review's words (lib/reviews/check). One row for a log, holding the newest
// answers. The quotes are pieces of the review: show them to nobody who could not read the review itself.
export const reviewChecks = pgTable(
  "review_checks",
  {
    logId: uuid("log_id").primaryKey(),
    promptVersion: text("prompt_version").notNull(),
    model: text().notNull(),
    textHash: text("text_hash").notNull(),
    status: text().notNull(),
    notCheckedReason: text("not_checked_reason"),
    aboutFilm: boolean("about_film"),
    aboutFilmQuote: text("about_film_quote"),
    reaction: boolean(),
    reactionQuote: text("reaction_quote"),
    specific: boolean(),
    specificQuote: text("specific_quote"),
    notWatched: boolean("not_watched"),
    notWatchedQuote: text("not_watched_quote"),
    passes: boolean(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    createdAt: moment("created_at").defaultNow().notNull(),
    checkedAt: moment("checked_at").defaultNow().notNull(),
  },
  (table) => [index("review_checks_checked_at_idx").on(table.checkedAt.desc(), table.logId)],
);

// A writer's "This is a review" on a text the check put in Thoughts, and what a person decided (lib/reviews/check).
// One row for a log, about the words it had when the writer asked: a row whose hash is not the words' hash now
// stands for nothing.
export const reviewAppeals = pgTable(
  "review_appeals",
  {
    logId: uuid("log_id").primaryKey(),
    textHash: text("text_hash").notNull(),
    status: text().default("open").notNull(),
    askedAt: moment("asked_at").defaultNow().notNull(),
    decidedAt: moment("decided_at"),
  },
  (table) => [index("review_appeals_status_asked_at_idx").on(table.status, table.askedAt, table.logId)],
);

// A writer's "I watched it" on a text the check read as saying they did not. One row for a log, about the words it
// had then, as above.
export const reviewWatched = pgTable("review_watched", {
  logId: uuid("log_id").primaryKey(),
  textHash: text("text_hash").notNull(),
  saidAt: moment("said_at").defaultNow().notNull(),
});

// What people send with "Report a problem": a problem they met, or something they would change (lib/feedback).
// Only the admins read it. A person's rows go when their account does.
export const feedback = pgTable(
  "feedback",
  {
    id: uuid().defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    kind: text(),
    message: text().notNull(),
    page: text().notNull(),
    createdAt: moment("created_at").defaultNow().notNull(),
  },
  (table) => [index("feedback_created_at_idx").on(table.createdAt.desc(), table.id), index("feedback_user_id_idx").on(table.userId)],
);

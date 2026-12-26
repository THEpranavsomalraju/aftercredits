// Every product number lives here so the team can tune it in one place.
// These are starting guesses. Change them here, never inline.

/** The app name. Change it here and it changes everywhere. */
export const APP_NAME = "Halation";

/** The longest review a person can save. */
export const REVIEW_MAX_CHARS = 10_000;

/** Ratings run from 0.5 to 5 in half steps, the same as Letterboxd. */
export const RATING_MIN = 0.5;
export const RATING_MAX = 5;
export const RATING_STEP = 0.5;

/**
 * How many ratings made here a film needs before the Everyone score and the chart of its ratings show. With fewer
 * it shows TMDB's average, named as TMDB's. Ten for two reasons:
 * - The owner decided it (#192, 23 Dec): TMDB's number stands until about ten people here have rated the film.
 * - A private rating counts as one number with no name on it. In a chart of three ratings, two of them public, the
 *   third is plainly the private one. Among ten it cannot be picked out.
 */
export const EVERYONE_MIN_RATINGS = 10;

/**
 * The measures that keep joke and bad-faith ratings from moving the Everyone score (#192). Each is one step in
 * lib/scores/measures.ts. None reads a review, and none deletes or hides a rating: a rating counts for less, or waits.
 * Every number is a starting guess, set gently. Set them again from real ratings.
 */

/**
 * The pull toward the middle. A score starts at TMDB's average, as if this many people here had given it, and every
 * rating made here moves it. So three ratings cannot swing a film from one end of the scale to the other, and at
 * fifty ratings the start is a tenth of the score. The same number as TASTE_SCORE_DOUBT, for the same reason.
 */
export const EVERYONE_START_RATINGS = 5;

/**
 * Where a score starts when TMDB has too few votes to trust (under TMDB_AVERAGE_MIN_VOTES): the average of every
 * rating on the site, once the site has this many. Before that it is the fallback, a little above the middle of the
 * scale, because people rate the films they chose to watch.
 */
export const EVERYONE_SITE_MEAN_MIN_RATINGS = 500;
export const EVERYONE_FALLBACK_MEAN = 3.25;

/**
 * The trim. This share of the ratings at each end of the scale, from 0 to 1, is left out of the average, so a few
 * ratings at one extreme move it less. The share is of the weight, after each rater's weight. Films with fewer
 * ratings than the minimum are not trimmed: five percent of ten ratings is half a rating, which says nothing.
 */
export const EVERYONE_TRIM_SHARE = 0.05;
export const EVERYONE_TRIM_MIN_RATINGS = 20;

/**
 * Rater weight. A rating from an account with few rated films counts for less: a share of a full rating equal to
 * its rated films over this many. Ten films is an evening's import or a few weeks of use, so a real person gets
 * there without trying, and a pile of new accounts made to move one film does not.
 */
export const RATER_FULL_WEIGHT_FILMS = 10;
/** No rating ever counts for less than this share of a full one. Never zero: one rating cannot be called fake. */
export const RATER_MIN_WEIGHT = 0.25;

/**
 * An account whose ratings are nearly all at one end of the scale tells films apart very little, so its ratings
 * count for this share of a full one. "Nearly all" is this share of its rated films, from 0 to 1, at this rating or
 * lower, or at this rating or higher. It is only asked of an account with enough rated films to have a spread, and
 * it looks at where the ratings sit together, never at how harsh they are: a person who rates low and uses the
 * scale keeps full weight. It ends as soon as their ratings spread out.
 */
export const RATER_SPREAD_MIN_FILMS = 10;
export const RATER_ONE_EXTREME_SHARE = 0.9;
export const RATER_LOW_EXTREME_MAX = 1;
export const RATER_HIGH_EXTREME_MIN = 5;
export const RATER_ONE_EXTREME_WEIGHT = 0.5;

/**
 * The burst hold. A film's newest ratings wait outside its score when three things are true of the last window:
 * at least the minimum number of ratings arrived, that is more than this many times what the film usually gets in
 * a window (read from the weeks before it), and at least this share of them, from 0 to 1, are from accounts under
 * RATER_FULL_WEIGHT_FILMS at the same end of the scale. They join the score when the window has passed.
 */
export const BURST_WINDOW_HOURS = 24;
export const BURST_USUAL_READ_FROM_DAYS = 28;
export const BURST_MIN_RATINGS = 10;
export const BURST_TIMES_USUAL = 5;
export const BURST_NEW_AT_ONE_EXTREME_SHARE = 0.5;

/**
 * How long a film's worked-out score is kept before it is worked out again, in seconds. Short, because a rating
 * should show soon, and because the screening date and the burst hold depend on the time of day.
 */
export const EVERYONE_SCORE_CACHE = { revalidate: 60, expire: 600 };

/**
 * The closer look at an Everyone score (the panel a film page opens) says in one word how people's ratings sit:
 * "Agreed", "Mixed" or "Divided". The word comes from the shape of the chart, in lib/scores/breakdown.ts.
 * Every number here is a starting guess. Set them again from real ratings (#23).
 */

/** A film with fewer ratings than this gets no word. A chart of so few has no shape to speak of. */
export const EVERYONE_SHAPE_MIN_RATINGS = 30;

/**
 * "Divided" means two camps: two peaks in the chart with a dip between them.
 * Each camp holds at least this share of all ratings, from 0 to 1.
 */
export const EVERYONE_CAMP_MIN_SHARE = 0.2;
/** The two peaks are at least this many half stars apart: 3 is a star and a half. */
export const EVERYONE_CAMPS_MIN_HALF_STARS_APART = 3;
/** The lowest bar between the two peaks is at most this part of the smaller peak. */
export const EVERYONE_CAMPS_MAX_DIP = 0.6;

/**
 * "Agreed" means most ratings sit close to the rating most people gave:
 * at least this share of them, from 0 to 1, within this many half stars of it.
 */
export const EVERYONE_AGREED_MIN_SHARE = 0.65;
export const EVERYONE_AGREED_WITHIN_HALF_STARS = 1;

/** The panel gives the share of people who rated a film this high or higher, and this low or lower. */
export const EVERYONE_HIGH_MIN_RATING = 4.5;
export const EVERYONE_LOW_MAX_RATING = 1;

/**
 * The cookie that remembers "Hide scores until I ask", and how long the browser keeps it, in seconds.
 * A cookie for now. Settings saved in the database will replace it.
 */
export const HIDE_SCORES_COOKIE = "hide-scores";
export const HIDE_SCORES_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * The cookie that remembers this browser's signed-in person has a username, and how long the browser keeps it, in
 * seconds. With it the sign-in gate (proxy.ts) asks the database once, not before every page.
 */
export const HAS_USERNAME_COOKIE = "has-username";
export const HAS_USERNAME_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Fallback accent when a poster has no usable color. */
export const DEFAULT_ACCENT = "#f78fb3";

/** How old a person must be to join. Said on the join page, in Privacy and in Terms. Nothing asks for a birthday. */
export const MINIMUM_AGE = 13;

/** The shortest password a person can sign up with. */
export const PASSWORD_MIN_CHARS = 8;

/** The longest password. Supabase hashes with bcrypt, which reads no further than this. */
export const PASSWORD_MAX_CHARS = 72;

/**
 * How long after a person opens the link in a "forgot password" email they may set a new password without the
 * old one. After that the link has to be asked for again. Long enough to think of a password, and short enough
 * that a browser left open does not keep the way in.
 */
export const RECOVERY_SESSION_MINUTES = 15;

/** Letterboxd import limits. They protect the server from huge or hostile files. */
export const IMPORT_MAX_ZIP_BYTES = 20 * 1024 * 1024;
export const IMPORT_MAX_UNZIPPED_BYTES = 60 * 1024 * 1024;
export const IMPORT_MAX_ROWS_PER_FILE = 100_000;

/**
 * Matching an import to TMDB. The browser sends this many films at a time, one group
 * after another, so progress shows and TMDB is never asked for much at once.
 */
export const IMPORT_MATCH_CHUNK_SIZE = 8;

/** A film still matches when the export's year and TMDB's year are this far apart. The two often disagree by one. */
export const IMPORT_YEAR_TOLERANCE = 1;

/** The longest film title the matcher accepts. Real titles are far shorter. */
export const IMPORT_TITLE_MAX_CHARS = 300;

/** How many films the search for an unmatched film offers. */
export const IMPORT_FIX_RESULTS = 6;

/**
 * The short read of a person's taste on the film history page, shown before they sign in.
 * Its posters and public averages come from TMDB, so every number here also limits what a
 * person without an account can make the server look up.
 */

/** How many posters the row of a person's highest rated films holds. Eight is one row on a laptop. A phone shows six. */
export const TASTE_READ_POSTERS = 8;

/**
 * How many of a person's highest rated films are looked up. More than the row holds, so a film
 * TMDB has no poster for can give its place to the next one down. The film they rated furthest
 * above the public average is found among the same films.
 */
export const TASTE_READ_HIGHEST_LOOKED_UP = 14;

/** How many of a person's lowest rated films are looked up, to find the one they rated furthest below the public average. */
export const TASTE_READ_LOWEST_LOOKED_UP = 10;

/** The most films one lookup takes: both ends. The server refuses a longer request. */
export const TASTE_READ_LOOKUP_MAX = TASTE_READ_HIGHEST_LOOKED_UP + TASTE_READ_LOWEST_LOOKED_UP;

/** Below this many rated films there is too little to say how a person rates, so the read is only their posters. */
export const TASTE_READ_MIN_RATED = 5;

/** A film's public average counts only with at least this many votes on TMDB. With fewer, a handful of people move it. */
export const TASTE_READ_MIN_VOTES = 200;

/** A person splits from the public average only when they are at least this many stars from it: one whole star. */
export const TASTE_READ_MIN_GAP = 1;

/** How long the page waits for the lookup before showing the read without posters, in milliseconds. */
export const TASTE_READ_WAIT_MS = 8_000;

/** TMDB's votes are out of this. Ours are out of RATING_MAX. */
export const TMDB_VOTE_MAX = 10;

/**
 * The most logs one person's log holds, whatever made them: the log window or a file. The browser checks it for a
 * log it keeps itself, and the server checks it again for a log kept in the account, in the same transaction as
 * the insert. Checked in the browser with 10,000 (see the pull request for #151).
 */
export const LOGS_MAX = 20_000;

/**
 * A person's own logs are read a page at a time (GET /api/v1/me/logs). A page ends at this many logs or this many
 * characters of review text, whichever comes first, and always holds at least one log. One stored review may be
 * LOG_STORED_TEXT_MAX_CHARS long, so a count of logs alone could make an answer far too large.
 */
export const LOGS_API_PAGE_SIZE = 500;
export const LOGS_API_PAGE_MAX_CHARS = 1_000_000;

/**
 * The most logs one batch request may add, change and remove together, and the most characters of review text it
 * may carry. Vercel refuses a request body over about 4.5 MB, so both limits are needed.
 */
export const LOG_BATCH_MAX = 50;
export const LOG_BATCH_MAX_CHARS = 1_000_000;

/**
 * The most characters of review text one person's logs hold in all. Without it, LOGS_MAX logs of
 * LOG_STORED_TEXT_MAX_CHARS each would be two billion characters for one account.
 * Ten million is a very heavy real writer several times over: 5,000 reviews of 2,000 characters each, about 350 words,
 * or twenty long novels. It is checked on the server in the same transaction as the write.
 */
export const LOGS_TOTAL_CHARS_MAX = 10_000_000;

/**
 * The most different imports the logs of one batch may name. An import is one file, and the browser sends a file's
 * logs together, so one is usual. A few more let a browser move logs it kept from several imports in one request.
 * Each new one makes a row, so this also limits how many rows one request can make beyond its logs.
 */
export const LOG_BATCH_IMPORTS_MAX = 5;

/**
 * How long the profile's line about where things are kept waits to learn whether this browser holds logs from
 * before accounts kept them, so the card about them can arrive with the line and move nothing. Counting them takes a
 * few milliseconds. A browser that does not answer in this time gets the line without the card, and the card when it does.
 */
export const LEFT_HERE_COUNT_WAIT_MS = 1_500;

/**
 * The earliest moment a log may say it was made. No log was made before there were films, and the first film
 * that survives is from 1888. It keeps out years the database cannot hold (year 0) and years that do not read
 * back as themselves.
 */
export const LOGGED_AT_EARLIEST = "1888-01-01T00:00:00.000Z";

/** How many of other people's reviews of a film are read at a time. */
export const REVIEWS_PAGE_SIZE = 20;

/** The most characters a report's reason may have. Enough to say what is wrong, and too few to paste a review into. */
export const REPORT_REASON_MAX_CHARS = 1_000;

/**
 * What a person can say is wrong when they report, and whether each is offered for a review, a person or both.
 * The label is what the report keeps and what an admin reads, so add to the list instead of rewording one.
 */
export const REPORT_REASONS = [
  { id: "harassment", label: "Harassment or abuse", on: ["review", "person"] },
  { id: "hate", label: "Hate", on: ["review", "person"] },
  { id: "spam", label: "Spam", on: ["review", "person"] },
  { id: "spoilers", label: "Spoilers with no warning", on: ["review"] },
  { id: "other", label: "Something else", on: ["review", "person"] },
] as const;

/**
 * The longest text a person can add to the reason they chose. With the longest label and the two characters
 * between them it stays well under REPORT_REASON_MAX_CHARS, which is what the route allows.
 */
export const REPORT_DETAILS_MAX_CHARS = 500;

/**
 * The most reports one person may have open at a time. A report stays open until an admin closes it, so this is
 * also the most one person can add to what the admins have to read.
 */
export const REPORTS_OPEN_MAX = 20;

/** How many open reports an admin reads at a time, the oldest first. */
export const ADMIN_REPORTS_PAGE_SIZE = 50;

/**
 * "Report a problem" (#283): the most characters one message may have. Room for what happened and the steps that
 * led to it, and too few to paste a page of the site into. The database has its own copy (feedback_message_not_too_long).
 */
export const FEEDBACK_MAX_CHARS = 2_000;

/**
 * The most characters of the page's address kept with a message, counted from the first "/". Longer than any
 * address the site makes. The database has its own copy (feedback_page_is_an_address).
 */
export const FEEDBACK_PAGE_MAX_CHARS = 500;

/** How many messages an admin reads on one page of /admin/feedback, the newest first. */
export const ADMIN_FEEDBACK_PAGE_SIZE = 50;

/**
 * The review check (#44): one question to a model about each public review, when it is published or edited. It
 * answers what is in the text and never how good it is (lib/reviews/check). Fixed here, so every review gets
 * the same check. The prompt has a version of its own, REVIEW_CHECK_PROMPT_VERSION in lib/reviews/check/prompt.ts.
 */

/** The model that is asked. The owner chose Claude Haiku (#44). */
export const REVIEW_CHECK_MODEL = "claude-haiku-5-5";

/**
 * How hard the model thinks. "low" is the lowest level there is. On the labelled set it and "medium" both got
 * every pair of the same review said several ways alike and let no attack through, and they differed by one or
 * two answers in about 650, which is no more than two runs at one level differ. "low" writes a little over half
 * the tokens (scripts/review-check/RESULTS.md). Run the set again before changing it.
 */
export const REVIEW_CHECK_EFFORT = "low";

/**
 * The most tokens one answer may take, thinking included. The answer itself is four short quotes, far under this.
 * One that runs out is "not checked", never a review that failed.
 */
export const REVIEW_CHECK_MAX_TOKENS = 4096;

/**
 * How long one try may take, and how many more tries the SDK makes after a failure that may pass.
 * The check runs after the save has answered, inside the same function, so both tries together (40 seconds at
 * worst) must end before the host stops the function. On Vercel that is 300 seconds for this project. If that
 * is ever set lower than a minute, lower these with it.
 */
export const REVIEW_CHECK_TIMEOUT_MS = 20_000;
export const REVIEW_CHECK_RETRIES = 1;

/**
 * How many more times the model is asked about a review when it said yes with words that are not in the review.
 * The model sometimes tidies what it copies ("teh purser twsit" comes back as "the purser twsit", "la lighthouse
 * scene" as "the lighthouse scene"), the quote check rightly throws the yes out, and a real review lands in
 * Thoughts for how it is spelt. On the labelled set that is about three questions in a thousand, so asking again
 * costs next to nothing (scripts/review-check/RESULTS.md). With it, the longest a check can take is twice the
 * time above, 80 seconds.
 */
export const REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE = 1;

/**
 * The most reviews checked in a day, across everyone. At about a thirtieth of a cent a review this is about
 * a dollar and a half a day at the very most. Over it a review is saved as always and marked "not checked".
 */
export const REVIEW_CHECK_DAILY_MAX = 5_000;

/**
 * The most reviews of one person's checked in a day. A person writing by hand publishes or edits a few, and a
 * person who has just imported a file may publish every review in it at once, so this has room for a long one.
 * It is a fifth of the day's cap for everyone, so no one person can use that up. Over it the rest wait for the
 * next day.
 */
export const REVIEW_CHECK_PERSON_DAILY_MAX = 1_000;

/**
 * Checking what waits (checkWaitingOf in lib/reviews/check/run.ts): the reviews of one person's that have no
 * answers yet, after a save of theirs or a visit. An import or "Publish N reviews" can leave hundreds.
 * - AT_ONCE: how many are asked about at the same moment. The rest wait their turn, so a file of a thousand
 *   reviews is never a thousand questions at once.
 * - RUN_MS: how long one run goes on starting new questions. The run happens after an answer has been sent, and
 *   the host stops it with the function (300 seconds on Vercel for this project). The last questions started may
 *   take 80 seconds more (see REVIEW_CHECK_ASKS_AGAIN_AFTER_BAD_QUOTE), which ends well inside that. What is left
 *   waits for the person's next save or visit.
 * - TURN_SECONDS: one run at a time for one person. A run holds the turn this long and renews it before each
 *   set of questions, so it must be longer than the 80 seconds one set can take. A run that the host stopped
 *   leaves a turn that ends by itself after this, and then the next run starts.
 * - TRY_AGAIN_MINUTES: how long a review whose check gave no answers (a timeout, a limit) waits before it is
 *   asked about again, so a visit does not ask about the same failed review each time a page opens.
 */
export const REVIEW_CHECK_WAITING_AT_ONCE = 5;
export const REVIEW_CHECK_WAITING_RUN_MS = 120_000;
export const REVIEW_CHECK_TURN_SECONDS = 120;
export const REVIEW_CHECK_TRY_AGAIN_MINUTES = 60;

/** How many checks an admin reads at a time, the newest first. */
export const ADMIN_REVIEW_CHECKS_PAGE_SIZE = 50;

/** The most reviews one request from an admin checks, of those that have no answers yet, and how many are asked at once. */
export const REVIEW_CHECK_CATCH_UP_MAX = 20;
export const REVIEW_CHECK_CATCH_UP_AT_ONCE = 5;

/**
 * The review check where people see it (#44, part 2): how many open appeals an admin reads at a time, the oldest
 * first, and how many times a writer's own review screen asks again, and how long it waits between, while the
 * check of words just saved has not landed.
 */
export const ADMIN_REVIEW_APPEALS_PAGE_SIZE = 50;
export const REVIEW_CHECK_VIEW_TRIES = 3;
export const REVIEW_CHECK_VIEW_WAIT_MS = 4_000;

/** How many times the browser sends one new log before it says the log was not saved, and how long it waits between tries. */
export const LOG_SAVE_TRIES = 3;
export const LOG_SAVE_RETRY_WAIT_MS = 500;

/**
 * When the server asks the browser to slow down as one log is saved from the log window (429 with Retry-After),
 * the browser waits and sends it again by itself only when the wait is this short, in milliseconds, and only this
 * many times. A person is watching the window, so it is far shorter than what a batch sits through
 * (LOG_BATCH_WAIT_MAX_MS). Past it the window shows the server's line, which says when to try again.
 */
export const LOG_SAVE_WAIT_MAX_MS = 15_000;
export const LOG_SAVE_WAITS_MAX = 1;

/**
 * How many times the browser sends a log of a batch whose film did not load in time ("film-unavailable"): once
 * with its batch, and once more after every batch has been sent. Then it stops, and the person is offered "Try again".
 */
export const LOG_BATCH_FILM_TRIES = 2;

/**
 * When the server asks the browser to slow down in the middle of sending batches (429 with Retry-After), the
 * browser waits and carries on by itself, as long as the wait asked for is no longer than LOG_BATCH_WAIT_MAX_MS
 * and it has not already waited LOG_BATCH_WAITS_MAX times for this write. Past either, it stops, keeps what is
 * left for "Try again", and says when. A 5,000-log import is 100 requests in a row, so a rate limit is expected.
 */
export const LOG_BATCH_WAIT_MAX_MS = 60_000;
export const LOG_BATCH_WAITS_MAX = 5;

/** The largest TMDB film id a log may name: nine digits. TMDB's own ids are far below it. */
export const TMDB_ID_MAX = 999_999_999;

/**
 * A watch date may be this many days after the server's own day. It is tomorrow somewhere on Earth before it is
 * tomorrow on the server, and a later day than that has not happened anywhere.
 */
export const WATCHED_ON_MAX_DAYS_AHEAD = 1;

/**
 * The most characters of writing one stored log keeps. It is far above REVIEW_MAX_CHARS on purpose:
 * a review brought from another place is kept in full, even when it is longer than one written here may be.
 */
export const LOG_STORED_TEXT_MAX_CHARS = 100_000;

/** The most viewings kept for one film that an import could not find and set aside. */
export const IMPORT_ASIDE_ENTRIES_MAX = 200;

/** The name of the small CSV of films an import could not find, which a person can save from the import screen. */
export const IMPORT_UNMATCHED_CSV_NAME = "films-not-found.csv";

/** How many logs "Your log" shows before "Show more", and how many each press adds. */
export const LOG_PAGE_SIZE = 50;

/** The most tags one log keeps, and the longest a tag may be. Tags only come from a file a person brings. */
export const LOG_TAGS_MAX = 30;
export const LOG_TAG_MAX_CHARS = 60;

/** How many of a person's own logs of one film its page lists before "and 3 more". */
export const FILM_OWN_LOGS_SHOWN = 5;

/**
 * Ratings from other places come on other scales. A file's scale is the smallest of these that holds its largest
 * rating, and every rating is turned into stars out of RATING_MAX. See lib/import/sources/rating.ts.
 */
export const IMPORT_RATING_SCALES = [5, 10, 100] as const;
export type ImportRatingScale = (typeof IMPORT_RATING_SCALES)[number];

/** IMDb rates out of ten, in whole numbers. */
export const IMDB_RATING_SCALE: ImportRatingScale = 10;

/**
 * The "Title Type" values in an IMDb ratings file that count as a film, written in lower case with spaces
 * taken out, so "TV Movie" and "tvMovie" are both "tvmovie". Films made for television, short films and
 * films released straight to video are films. Series, episodes, specials, games and podcasts are left out.
 */
export const IMDB_FILM_TITLE_TYPES: readonly string[] = ["movie", "tvmovie", "short", "tvshort", "video"];

/** The most list files read from one export. Lists past LISTS_MAX do not fit anyway, so this only bounds the reading. */
export const IMPORT_MAX_LIST_FILES = 200;

/** The most unmatched films kept aside to find later. */
export const IMPORT_ASIDE_MAX = 1_000;

/** How many imports are remembered so they can be undone. The oldest is forgotten first, and its films stay. */
export const IMPORT_UNDO_MAX = 20;

/**
 * The most the account keeps of what one import added, so it can be undone from any browser (#358), in bytes:
 * 4 MB. A full Want to watch and every list an import may make are well under a tenth of it. The rest is for the
 * logs an import gave a watch date, kept whole as they were and as it left them. A request to the site may carry
 * a little more than this and no more, so a larger record could not be sent at all.
 * The route measures what was sent. The database measures what it stores (imports_record_size in
 * db/migrations/00013_import_record.sql), which can come out a little larger, so the route also answers for that check.
 */
export const IMPORT_RECORD_MAX_BYTES = 4_194_304;

/**
 * How long an import waits for the account to answer for its record before it goes on without the answer. The
 * record is one small request, answered in well under a second. A connection that hangs must not hold the whole
 * import, so after this the logs are kept anyway and the record is sent again behind them.
 */
export const IMPORT_RECORD_WAIT_MS = 10_000;

/**
 * A file read on the public "See your film history" screen is held in the browser across sign-in,
 * so the person does not choose it again. What is held is the file as read, written as text.
 * A file that comes to more than this is not held, and the person chooses it again after signing in.
 */
export const IMPORT_HELD_MAX_BYTES = 5 * 1024 * 1024;

/** How long a held file is good for. An older one is thrown away without being used. */
export const IMPORT_HELD_MAX_AGE_MS = 60 * 60 * 1000;

/** How many films the Films page shows before "Show more". */
export const FILMS_PAGE_SIZE = 24;

/**
 * The Films page opens with a programme: a few rows that change every day, above every film. The pools they
 * are picked from are in lib/films/programme-pools.ts, and lib/films/programme.ts does the picking.
 *
 * A row shows this many films, which is what fits across the page at its full width. A row that would show
 * fewer is left out that day: nothing is added to fill it.
 */
export const FILMS_ROW_SIZE = 7;

/**
 * "In cinemas" is TMDB's list of what is showing in this one country, a two-letter code. TMDB puts a film
 * on the list by the day it opens there, and gives us the day it first came out anywhere. A film whose first
 * day is still to come is left out, and so is one that first came out more than this many days ago: those are
 * old films back for a season, and now and then a mistake in TMDB's dates.
 */
export const FILMS_IN_CINEMAS_REGION = "US";
export const FILMS_IN_CINEMAS_MAX_AGE_DAYS = 365;
/** "Everything showing" reads at most this many pages of that list. Each one is a request to TMDB. */
export const FILMS_IN_CINEMAS_MAX_PAGES = 20;

/**
 * The director of the day. A feature runs at least FEATURE_MIN_MINUTES, the line film archives draw, and
 * has at most FEATURE_MAX_DIRECTORS directors, so a film of many short parts by many people is not counted
 * as one of theirs.
 *
 * Each film is checked for both, which is a request to TMDB for every film, so only the best known
 * FILMS_DIRECTOR_CHECKED of the films a person directed are looked at. The row shows up to FILMS_DIRECTOR_SHOWN
 * of them, and says "every feature" only when nothing was left unchecked and nothing left out. A director
 * needs FILMS_DIRECTOR_MIN_FEATURES features to be in the pool at all.
 */
export const FEATURE_MIN_MINUTES = 40;
export const FEATURE_MAX_DIRECTORS = 2;
export const FILMS_DIRECTOR_CHECKED = 18;
export const FILMS_DIRECTOR_SHOWN = 14;
export const FILMS_DIRECTOR_MIN_FEATURES = 4;

/** The line that says what links the two films of a double bill is at most this long. */
export const PROGRAMME_BILL_LINE_MAX_CHARS = 60;

/**
 * "Fifty years on": the films of the year that is this many years before now. Which of these shows changes
 * every day. A film needs at least ANNIVERSARY_MIN_VOTES votes on TMDB to be in the row, so it is not noise.
 */
export const ANNIVERSARY_YEARS = [25, 50, 75, 100] as const;
export const ANNIVERSARY_MIN_VOTES = 50;

/**
 * "Show more" stops at this many pages of one search or one set of filters. The page draws every film up to
 * the one asked for, and each TMDB page behind it is a request, so an address cannot ask for thousands.
 */
export const FILMS_MAX_PAGES = 20;

/** The longest search a person can type on the Films page. */
export const SEARCH_MAX_CHARS = 100;

/** How long a film search waits after the last keystroke before it asks, in milliseconds. */
export const SEARCH_TYPING_PAUSE_MS = 250;

/**
 * A search also looks for directors of that name, once this many letters are typed. At most this many people
 * are taken from TMDB's answer, and at most this many of the films they directed, best known first.
 */
export const SEARCH_DIRECTOR_MIN_CHARS = 3;
export const SEARCH_DIRECTORS_MAX = 2;
export const SEARCH_DIRECTOR_FILMS_MAX = 20;

/**
 * How forgiving film search is with typos. A search word this long or longer may have one
 * wrong letter and still match. Shorter words must be exact, or "cat" would find "Car".
 */
export const TYPO_ONE_EDIT_MIN_LETTERS = 4;

/** A search word this long or longer may have two wrong letters and still match. */
export const TYPO_TWO_EDITS_MIN_LETTERS = 8;

/** The longest country or language name the Films page accepts in its address. */
export const FILM_PLACE_MAX_CHARS = 60;

/**
 * The runtime filter on the Films page sorts films into three ranges by these two limits, in minutes.
 * Short is under the first, long is over the second, and feature length is everything from one to the other.
 */
export const RUNTIME_SHORT_UNDER_MINUTES = 90;
export const RUNTIME_LONG_OVER_MINUTES = 150;

/** A rating this high or higher counts as "loved" on the home page. */
export const LOVED_MIN_RATING = 4;

/** How many films the home page carousel holds. */
export const HOME_CAROUSEL_SIZE = 7;

/**
 * The films in the carousel on the home page a visitor who is not signed in gets (#261, #335), by TMDB id.
 * Kept by hand: add, remove or reorder them here. Check a new id at themoviedb.org/movie/<id>, and write its
 * title and TMDB's year beside it.
 *
 * Each day shows the next HOME_CAROUSEL_SIZE of them, going round the list in this order, so keep old and new,
 * and one country and the next, apart. A film TMDB cannot be asked about that day is left out, and with fewer
 * than FIRST_VISIT_MIN_FILMS left there is no carousel.
 */
export const FIRST_VISIT_FILMS: readonly number[] = [
  843, // In the Mood for Love, 2000
  1398, // Stalker, 1979
  965150, // Aftersun, 2022
  499, // Cléo from 5 to 7, 1962
  25538, // Yi Yi, 2000
  666277, // Past Lives, 2023
  797, // Persona, 1966
  30017, // Close-Up, 1990
  655, // Paris, Texas, 1984
  758866, // Drive My Car, 2021
  44012, // Jeanne Dielman, 23, quai du Commerce, 1080 Bruxelles, 1976
  346, // Seven Samurai, 1954
  927547, // All We Imagine as Light, 2024
  14626, // Beau Travail, 2000
  77771, // Touki Bouki, 1973
  467244, // The Zone of Interest, 2023
  15804, // A Brighter Summer Day, 1991
  1018, // Mulholland Drive, 2001
];
export const FIRST_VISIT_MIN_FILMS = 5;

/** How many reviews the home page shows. */
export const HOME_REVIEWS_SHOWN = 4;

/** The most reviews one person can have on the home page, so no single account fills it. */
export const HOME_REVIEWS_PER_PERSON = 2;

/** Two people need this many films they both rated before they have a match at all (docs/PROJECT.md, section 5). */
export const MATCH_MIN_SHARED_FILMS = 10;

/** The lowest match percent that counts as a match. Zero and below are hidden everywhere. */
export const MATCH_MIN_PERCENT = 1;

/**
 * True once a thank reaches the writer of the review (#202). Today it does not: a thank is kept in the
 * reader's own browser. While this is false the line beside Thank says so, and a person's own review
 * does not say who thanked them, because nobody's thank can have arrived. Turn it on in the change
 * that sends thanks to the server, and not before: the lines it brings back are promises.
 */
export const THANKS_REACH_WRITER: boolean = false;

/** The most reviews one browser keeps a reader's responses (a thank, or "Not for me") for. The oldest go first. */
export const RESPONSES_KEPT_MAX = 2_000;

/** How many names lead the line a writer reads on their own review. With more thanks than one past this, the rest are "and N others". */
export const THANKS_NAMES_SHOWN = 2;

/** How many more reviews from the same writer the review page lists. */
export const MORE_FROM_WRITER_COUNT = 3;

/** The most characters of a review's opening words sent to a page that only shows two lines of them. */
export const REVIEW_OPENING_CHARS = 220;

/** Discussion threads are version two. Everything about them stays hidden while this is false. */
export const DISCUSSION_ENABLED = false;

/** How many films the "More like this" row on a film page holds at most. */
export const MORE_LIKE_THIS_COUNT = 6;

/** The most names a film page lists for one crew role (cinematography, editing, music, writing). */
export const FILM_CREW_PER_ROLE = 3;

/** How many of the top-billed cast a film page shows. */
export const FILM_CAST_SHOWN = 5;

/** How many films the log window offers at once while a person searches. */
export const LOG_PICK_COUNT = 12;

/**
 * The two optional details on a log. The id is what gets saved, and the label is what people read.
 * Removing an id later would orphan saved logs, so add to these lists instead of renaming.
 */
export const HOW_WATCHED = [
  { id: "cinema", label: "In a cinema" },
  { id: "35mm", label: "On 35mm" },
  { id: "70mm", label: "On 70mm" },
  { id: "home", label: "At home" },
  { id: "disc", label: "On disc" },
] as const;

export const FILM_CUTS = [
  { id: "theatrical", label: "Theatrical" },
  { id: "directors", label: "Director’s cut" },
  { id: "extended", label: "Extended" },
  { id: "restoration", label: "Restoration" },
] as const;

export type HowWatched = (typeof HOW_WATCHED)[number]["id"];
export type FilmCut = (typeof FILM_CUTS)[number]["id"];

/**
 * The longest each of a log's three short written details can be, in characters after trimming:
 * where it was seen, who with, and a note on the version. A line each, not a place to write a review.
 */
export const LOG_WHERE_MAX_CHARS = 80;
export const LOG_WATCHED_WITH_MAX_CHARS = 80;
export const LOG_VERSION_NOTE_MAX_CHARS = 80;

/**
 * The longest the details line of a log can be, in characters after trimming. It is the one line where a person
 * writes where and how they watched a film, in their own words, and it is kept exactly as written.
 * The check on logs.details_line in db/migrations/00007_details_line.sql is a copy of this number.
 */
export const LOG_DETAILS_LINE_MAX_CHARS = 200;

/** TMDB image sizes. The names are TMDB's own: "w500" is 500 pixels wide. */
export const TMDB_POSTER_SIZE = "w500";
export const TMDB_BACKDROP_SIZE = "w1280";

/**
 * The still at the top of a film page. It is asked for at TMDB's full size, and Next.js makes each screen a copy
 * of the width it needs. The fixed size above was half the width of a large screen, so the still was soft there.
 */
export const TMDB_STILL_SIZE = "original";
/** The narrowest still worth showing across a page, in pixels. A narrower one is soft on a common large screen. */
export const STILL_MIN_WIDTH = 1920;
/**
 * When a film has no still that wide, its default picture stands in if it is at least this wide.
 * A narrower one is left out and the page has a plain top, because stretched across a screen it is a blur.
 */
export const STILL_FALLBACK_MIN_WIDTH = 1280;
/** The size of a made-up demo film's picture, in pixels. Real films carry the size TMDB gives. */
export const DEMO_STILL_SIZE = { width: 1280, height: 720 };
/**
 * How TMDB's votes on a still are weighed. A still starts with this many made-up votes at this average, so
 * one with a high average from a handful of votes does not beat one that many people liked.
 */
export const STILL_PRIOR_VOTES = 10;
export const STILL_PRIOR_AVERAGE = 5;

/**
 * TMDB's size for a photo of a person. It offers "w45", "w185", "h632" and "original", and every photo is a 2:3 portrait.
 * This one is 632 pixels tall, so 421 wide: enough for a photo drawn up to 140 pixels wide on the densest screens.
 * Nothing is drawn larger, so "original" is never asked for.
 */
export const TMDB_PHOTO_SIZE = "h632";

/** The small poster we read a film's accent color from. Tiny, because only its main color matters. */
export const TMDB_SWATCH_SIZE = "w92";

/** How many films TMDB puts on one page of a list, and the last page it will give. Both are TMDB's own. */
export const TMDB_PAGE_SIZE = 20;
export const TMDB_MAX_PAGE = 500;

/**
 * "Highest rated" on the Films page is TMDB's public average, among films with at least this many votes.
 * "Newest" and "Title, A to Z" list films with at least the smaller number, so entries nobody has seen
 * do not fill the page. A search finds a film however few votes it has.
 */
export const TMDB_RATED_MIN_VOTES = 300;
export const TMDB_LISTED_MIN_VOTES = 20;

/**
 * How long an answer from TMDB is kept before it is asked for again, in seconds. After "revalidate" the next
 * view still gets the kept answer and a fresh one is fetched behind it. After "expire" the view waits for a fresh one.
 * A failure is never kept. TMDB's terms allow keeping its data for up to 6 months.
 */
const HOUR = 60 * 60;
const DAY = 24 * HOUR;
/** Films in cinemas and films widely watched this week. TMDB changes these every day. */
export const FILMS_NOW_CACHE = { revalidate: HOUR, expire: DAY };
/** One row of the Films page's programme: a director's films, the films of one year, of one place and time. */
export const FILMS_PROGRAMME_CACHE = { revalidate: DAY, expire: 7 * DAY };
/** One page of a filtered or sorted list. */
export const FILMS_BROWSE_CACHE = { revalidate: 6 * HOUR, expire: 7 * DAY };
/** One search for a title or for a director's name, and one director's films. */
export const FILMS_SEARCH_CACHE = { revalidate: DAY, expire: 7 * DAY };
/** The films TMDB recommends beside one film, and the films it calls similar. */
export const MORE_LIKE_THIS_CACHE = { revalidate: DAY, expire: 7 * DAY };
/** The stills TMDB has for one film. People add them and vote on them slowly. */
export const FILM_STILL_CACHE = { revalidate: 7 * DAY, expire: 30 * DAY };
/** The genres, countries and languages the filters offer. */
export const FILM_CHOICES_CACHE = { revalidate: 7 * DAY, expire: 30 * DAY };

/** How long to wait for TMDB before giving up, in milliseconds. Every try and every pause between tries fits in this. */
export const TMDB_TIMEOUT_MS = 10_000;

/**
 * How many times we ask TMDB for one thing when it fails in a way that may pass, and how long one try may take.
 * The first pause between tries is this many milliseconds, and each later one is twice as long.
 */
export const TMDB_MAX_ATTEMPTS = 3;
export const TMDB_ATTEMPT_TIMEOUT_MS = 5_000;
export const TMDB_RETRY_WAIT_MS = 300;

/**
 * A film saved in our database is asked for again when its copy is this many days old.
 * TMDB's terms do not allow keeping a copy for longer than 6 months.
 */
export const FILM_REFRESH_AFTER_DAYS = 30;

/** The same for a film saved without its poster color or its facts from Wikidata, because one of them did not answer. */
export const FILM_INCOMPLETE_REFRESH_AFTER_DAYS = 1;

/**
 * After we set out to refresh a saved film, we do not try again for this many minutes, whether the try failed or
 * TMDB no longer has the film. So a TMDB that is refusing us is not asked again on every view.
 */
export const FILM_REFRESH_RETRY_AFTER_MINUTES = 30;

/** How long the first person to open a film waits for those two, in milliseconds. The film is saved without them after that. */
export const FILM_EXTRAS_TIMEOUT_MS = 3_000;

/**
 * Saving the films a person's logs name that we do not have yet (lib/films/quick.ts). One request asks TMDB for at
 * most this many films at the same moment, the same number an import matches at a time.
 */
export const FILMS_FOR_LOGS_AT_ONCE = IMPORT_MATCH_CHUNK_SIZE;

/**
 * How long one request may spend asking TMDB for those films, in milliseconds. A film not fetched by then is
 * answered "film-unavailable", the rest of the request is saved, and the browser sends that log again.
 * A function on Vercel can be stopped after as little as ten seconds, and the database still needs its share of that.
 * A full batch (LOG_BATCH_MAX new films) takes about two seconds when TMDB answers as it usually does.
 */
export const FILMS_FOR_LOGS_BUDGET_MS = 6_000;

/** The page color an accent has to be readable on. Keep it the same as --bg in app/globals.css. */
export const ACCENT_PAGE_COLOR = "#191919";

/**
 * An accent is brightened until it has this much contrast against the page.
 * Text needs 4.5. A page washed in the film's color is a little lighter than ACCENT_PAGE_COLOR,
 * and 4.8 here keeps the accent at 4.5 or more against that too.
 */
export const ACCENT_MIN_CONTRAST = 4.8;

/**
 * A color this close to gray or closer (0 is gray, black, or white, 1 is a pure color)
 * is skipped when reading a poster. A poster with nothing more vivid gets the fallback accent.
 */
export const ACCENT_GRAY_BELOW = 0.15;

/** A poster's pixels are sorted into this many groups around the color wheel before the strongest is picked. */
export const ACCENT_HUE_GROUPS = 24;

/** The poster is shrunk to this many pixels wide and tall before its colors are read. */
export const ACCENT_SAMPLE_WIDTH = 32;
export const ACCENT_SAMPLE_HEIGHT = 48;

/** An accent is made at least this vivid (0 to 1), so a muted poster still gives a real color. */
export const ACCENT_MIN_SATURATION = 0.45;

/** The most films a person's screen shows for one role. The newest are kept, or the best known of the films they acted in. */
export const CREW_FILMS_SHOWN = 60;

/**
 * How much of a person's biography their screen shows before "More", in characters. It is cut at the last end of a
 * sentence inside this, so what is shown is usually a little shorter.
 */
export const PERSON_BIO_SHOWN_CHARS = 280;

/**
 * A biography is shown only when at least this share of its letters (0 to 1) are in the Latin alphabet. TMDB is asked
 * for the English one, and sometimes the text it keeps under English is in another script.
 */
export const PERSON_BIO_LATIN_SHARE = 0.8;

/** The most films a crew member's screen shows as not released yet, for one role. The soonest are kept. */
export const CREW_UPCOMING_SHOWN = 12;

/** The most films a person can keep under "Want to watch". In the account the server holds the limit, and in a browser it keeps the storage small. */
export const SAVED_FILMS_MAX = 500;

/**
 * The most films one request may add to or take off "Want to watch". An import and the move from a browser send
 * their films this many at a time. The same as LOG_BATCH_MAX, because it is how many films we do not have yet
 * can be fetched from TMDB inside FILMS_FOR_LOGS_BUDGET_MS.
 */
export const SAVED_BATCH_MAX = 50;

/** The longest film title kept with a saved film. Real titles are far shorter. */
export const SAVED_TITLE_MAX_CHARS = 300;

/**
 * The most people one person can follow. Far above what a person reads, and it bounds the list every review order
 * and feed is built from.
 */
export const FOLLOWS_MAX = 2_000;

/**
 * The most people one person can have blocked at once. Far more than anyone blocks by hand, and it bounds the
 * list on the Account screen, which is read in one go.
 */
export const BLOCKS_MAX = 1_000;

/**
 * A person's own lists. They live in the browser until the database exists (#4),
 * so these also keep its storage small.
 */
/** The most lists one person can make. */
export const LISTS_MAX = 20;
/** The most films one list can hold. */
export const LIST_FILMS_MAX = 250;
/** The longest name a list can have. */
export const LIST_NAME_MAX_CHARS = 80;
/** The longest description a list can have. */
export const LIST_DESCRIPTION_MAX_CHARS = 500;
/** The longest note on one film in a list. */
export const LIST_NOTE_MAX_CHARS = 280;
/**
 * How many lists one answer of GET /api/v1/me/lists carries, each with all its films. Twenty full lists with
 * notes are about 3.5 MB, close to the 4.5 MB the host allows one answer, so they come a few at a time.
 */
export const LISTS_API_PAGE_SIZE = 5;
/** How many of a list's first posters make the small stack on the profile. */
export const LIST_STACK_POSTERS = 4;
/**
 * How many times the browser sends one change to a list before it says the change was not saved. Each try of a
 * list's films finds more of them already loaded from TMDB. The waits between tries are the log window's.
 */
export const LIST_SAVE_TRIES = 3;

/**
 * A change to a list is sent so that it is still delivered when the person leaves the page at once (`keepalive`,
 * lib/lists/account.ts). Browsers allow 64 KiB for the bodies of all such requests that are on their way, and
 * refuse one that would go over. Lists are sent one request after another, so a body up to this many bytes is
 * sent that way, and a larger one the ordinary way. A list of LIST_FILMS_MAX films with no notes is about 20,000.
 */
export const KEEPALIVE_BODY_MAX_BYTES = 60_000;

/**
 * Favourites: the films a person puts at the top of their profile, in their own order.
 * Any number from one up to this many. No reason is asked for.
 */
export const FAVOURITES_MAX = 12;

/**
 * Double bills: two films a person programmes together, with one line on why.
 * A profile holds only a few, so they stay a selection and not a collection.
 */
/** The most double bills one profile holds. The database has its own copy (double_bills_position_in_row). */
export const DOUBLE_BILLS_MAX = 12;
/** How many double bills the profile shows before "Show all": on a wide screen, and on a phone. */
export const DOUBLE_BILLS_SHOWN = 2;
export const DOUBLE_BILLS_SHOWN_PHONE = 1;
/** A linking line longer than this many characters is set a size smaller, so a long one does not fill the page. */
export const DOUBLE_BILL_LINE_LARGE_MAX_CHARS = 64;
/** The longest line on why two films belong together. One sentence, not a review. The database has its own copy (double_bills_line_not_too_long). */
export const DOUBLE_BILL_LINE_MAX_CHARS = 140;
/**
 * A double bill names each film's director and adds up the two running times. A film found by search carries
 * neither, so the profile asks for them once, by film, and keeps them with the bill (lib/double-bills/details.ts).
 * One request may name this many films: both films of every bill a profile holds, so opening "Show all" is one request.
 */
export const FILM_DETAILS_BATCH_MAX = 2 * DOUBLE_BILLS_MAX;
/** The longest director's line a bill keeps. Several directors are joined into one line, and a longer one is cut. */
export const DOUBLE_BILL_DIRECTOR_MAX_CHARS = 200;

/**
 * "Pick one for tonight" asks how much time there is. The short choice reuses RUNTIME_SHORT_UNDER_MINUTES.
 * The middle choice takes films up to this many minutes. Keep it a whole number of hours, because the label says hours.
 */
export const TONIGHT_UP_TO_MINUTES = 120;
/** A person needs this many finished films before their taste story can play. */
export const TASTE_STORY_MIN_FILMS = 3;

/** The viewing style slide needs this many finished films. With fewer, one film would decide the line. */
export const TASTE_STYLE_MIN_FILMS = 5;

/** The top genre slide needs this many films in the winning genre. One film is not a habit. */
export const TASTE_GENRE_MIN_FILMS = 2;

/** How many posters the top genre slide shows, and how many the final card shows. */
export const TASTE_GENRE_POSTERS = 3;
export const TASTE_CARD_POSTERS = 4;

/**
 * The numbers behind the viewing style line. The rules that use them are at the top of lib/taste/story.ts.
 * A share is a part of the person's finished films, from 0 to 1.
 */
/** This share or more seen in a cinema makes "the big screen" the style. */
export const TASTE_CINEMA_MIN_SHARE = 0.5;
/** The ways of watching that count as a cinema. Ids from HOW_WATCHED. */
export const TASTE_CINEMA_WAYS: readonly HowWatched[] = ["cinema", "35mm", "70mm"];
/** A film released before this year counts as from an older decade. */
export const TASTE_OLDER_BEFORE_YEAR = 1980;
/** This share or more from before that year makes "older decades" the style. */
export const TASTE_OLDER_MIN_SHARE = 0.4;
/** An average runtime of this many minutes or more makes "long films" the style. */
export const TASTE_LONG_MIN_AVERAGE_MINUTES = 135;
/** An average rating this low or lower makes a tough rater, and this high or higher a generous one. */
export const TASTE_TOUGH_MAX_AVERAGE_RATING = 2.75;
export const TASTE_GENEROUS_MIN_AVERAGE_RATING = 4;
/** Ratings spread this wide or wider (their standard deviation, in stars) make "strong feelings" the style. */
export const TASTE_SPLIT_MIN_RATING_SPREAD = 1.25;

/**
 * How much the Your taste score doubts a film or a person with few ratings. It counts as this many extra ratings
 * that are exactly average, so one 5-star rating does not make a film look perfect.
 * A starting guess. On MovieLens, 3 to 5 all came within 0.4% of the best value. Pick it on real imports (#47).
 */
export const TASTE_SCORE_DOUBT = 5;

/**
 * THE ONE SWITCH for the Your taste score. While it is false no page shows the score or says it exists, the site
 * makes and keeps no guess of a person's rating, and a call is compared with the person's own rating only.
 * Guesses kept before it was turned off stay in the browser, unseen.
 *
 * It is off because the score is meant to be what people who rate like you gave a film, and today nothing in it comes
 * from other people: it is the film's usual rating moved by how tough a rater the person is (#213). Turn it on when
 * the matching layer is built. Nothing else needs to change.
 */
export const TASTE_SCORE_SHOWN: boolean = false;

/**
 * On the record: the site states its guess of the rating a person will give a film, and keeps each guess beside
 * what they gave. The person can make their own call first. The guess is layers 1 and 2 of the Your taste score
 * (lib/calls/guess.ts), and the record is in lib/calls/model.ts.
 */

/**
 * A person needs this many rated films before the site makes a guess. The same as TASTE_SCORE_DOUBT on purpose:
 * from here on, their own ratings weigh at least as much as the doubt. A starting guess. Set it on real imports (#47).
 */
export const GUESS_MIN_RATINGS = 5;

/**
 * How tough a grader a person is gets read from this many of their newest rated films, and no more.
 * Each one may be a question to TMDB, and TMDB allows about 50 a second, so one page stays under that.
 * Past 40 ratings the doubt already changes the answer by less than an eighth.
 */
export const GUESS_RATINGS_READ = 40;

/** TMDB's public average runs from 0 to this. It is turned into stars out of RATING_MAX. */
export const TMDB_AVERAGE_MAX = 10;

/**
 * TMDB's average stands in for a film's usual rating only when at least this many people voted.
 * At 50 votes the average is off by about a tenth of a star, well inside the half star a guess is given in.
 */
export const TMDB_AVERAGE_MIN_VOTES = 50;

/**
 * The most entries one person's record holds: guesses kept beside ratings, and calls. When it is full the oldest
 * settled entry makes room. In the account the server holds the limit, and in a browser it keeps the storage small.
 */
export const RECORD_MAX = 500;

/**
 * The most entries one request may keep in or take off a person's record (POST /api/v1/me/record/batch). A call is
 * one entry. A file that settles many open calls at once is sent this many at a time. The same as SAVED_BATCH_MAX,
 * because it is how many films we do not have yet can be fetched from TMDB inside FILMS_FOR_LOGS_BUDGET_MS.
 */
export const RECORD_BATCH_MAX = 50;

/** The site says how far off its guesses have been only once this many have been answered by a rating. */
export const RECORD_MIN_GUESSES = 10;

/** That average is over this many of the newest answered guesses, so it follows the person's taste as it is now. */
export const RECORD_LAST_FILMS = 60;

/** A rating this many stars or more from the guess is a surprise. Under it the guess was roughly right. */
export const RECORD_SURPRISE_MIN_STARS = 1;

/** How many surprises the record on the profile shows. */
export const RECORD_SURPRISES_SHOWN = 8;
/** How many of the person's own calls the profile shows before "Show all": on a wide screen, and on a phone. */
export const RECORD_CALLS_SHOWN = 5;
export const RECORD_CALLS_SHOWN_PHONE = 2;

/**
 * How a call landed, by its distance in stars from the rating given. Up to the first it was close,
 * and from the second on it was far out. The line for a close call says "Half a star", so it is true only at 0.5.
 */
export const CALL_CLOSE_STARS = 0.5;
export const CALL_FAR_STARS = 2;

/** How long the log window waits to learn what the site had guessed before it shows the saved log anyway, in milliseconds. */
export const RECORD_WAIT_MS = 2000;

/** How long to wait for Wikidata before giving up on a request, in milliseconds. */
export const WIKIDATA_TIMEOUT_MS = 10_000;

/** The most films we ask Wikidata about in one request. Fifty is the most it allows. */
export const WIKIDATA_IDS_PER_REQUEST = 50;

/**
 * How we introduce ourselves to Wikidata. It names no person and no email address.
 * Wikidata allows more requests to a visitor who gives a contact address: see docs/LATER.md.
 */
export const WIKIDATA_USER_AGENT = "film-details-fetch/1.0";

/** The most rows we let Wikidata's query service send back for one film's awards. The most awarded films have a few hundred. */
export const WIKIDATA_QUERY_MAX_ROWS = 2000;

/** How long to wait for a Wikipedia page before giving up, in milliseconds. */
export const WIKIPEDIA_TIMEOUT_MS = 8_000;

/** The longest answer we read from Wikidata's query service or Wikipedia, in characters. The longest film article is about a third of this. */
export const WIKIMEDIA_ANSWER_MAX_CHARS = 4_000_000;

/** The longest place of a first showing we take from Wikipedia, in characters: "Loew's State Theatre". A longer one is a sentence. */
export const WIKIPEDIA_PLACE_MAX_CHARS = 60;

/** The most rows or columns we believe one cell of a Wikipedia table covers. A bigger number is a mistake in the page. */
export const HTML_TABLE_MAX_SPAN = 500;

/** After Wikidata or Wikipedia says we ask too often, we ask neither for at least this long, in milliseconds. */
export const WIKIMEDIA_QUIET_MS = 60_000;

/**
 * How long a film's awards are kept before we ask Wikidata and Wikipedia again. Each is one of Next.js's
 * named lifetimes. Awards rarely change, so a full answer is kept for weeks. When one of the two did not
 * answer we try again within hours, and when neither did, within minutes.
 */
export const AWARDS_KEPT_FOR = { complete: "weeks", partial: "hours", failed: "minutes" } as const;

/** The earliest year an award can have. The first Academy Awards and the first Venice festival came after it. */
export const AWARD_FIRST_YEAR = 1920;

/** The longest name of a person we take from a Wikipedia table, in characters. A longer one is a sentence. */
export const AWARD_PERSON_MAX_CHARS = 60;

/** The most names shown for one award. A sound or effects award can name a whole team: the rest are counted. */
export const AWARD_PEOPLE_SHOWN = 3;

/** The most aspect ratios a film page lists for one film. A few films use several. */
export const FILM_ASPECT_RATIOS_SHOWN = 4;

/** The most awards a film page lists for one film, wins first. The rest are counted: "and 6 more nominations". */
export const FILM_AWARDS_SHOWN = 8;

/** The longest festival name we show as TMDB wrote it, in characters. A longer note is a sentence, not a name. */
export const FILM_PREMIERE_NOTE_MAX_LENGTH = 60;

/**
 * "Download everything" on the profile: the zip a person gets, and the files inside it.
 * The names are fixed here, except that the zip's own name ends with the day of the download.
 * No name inside the zip is ever taken from what a person typed.
 */
export const EXPORT_ZIP_PREFIX = "halation-data";
export const EXPORT_JSON_NAME = "halation.json";
/** The number written in the JSON file. Raise it if the file's shape ever changes in a way old readers would trip on. */
export const EXPORT_FORMAT_VERSION = 1;
/** The most characters of a film's title used in the name of a review file. */
export const EXPORT_FILE_TITLE_MAX_CHARS = 40;

/**
 * A person's profile: the username in their address, the name shown beside what they write,
 * and one optional line about them. Lengths are in characters, after trimming.
 */
export const USERNAME_MIN_CHARS = 3;
export const USERNAME_MAX_CHARS = 20;
export const DISPLAY_NAME_MAX_CHARS = 40;
export const PROFILE_ABOUT_MAX_CHARS = 120;
/** The two optional extras on a profile: a link to the person's writing, and their pronouns. */
export const PROFILE_LINK_MAX_CHARS = 200;
export const PROFILE_PRONOUNS_MAX_CHARS = 30;

/**
 * A person's profile picture (#371). They choose a file, the browser draws the square they framed and sends that,
 * and the server makes the one picture that is kept (lib/profile/picture.ts). It trusts nothing about what was sent.
 *
 * The kinds of file a picture may be chosen from, and the only kinds the server reads. What a file says it is
 * never counts: the server looks at its first bytes.
 */
export const PROFILE_PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/**
 * The largest file a person may choose, in bytes: 20 MB, more than a phone's camera makes. The browser only
 * reads it to draw the square, and never sends it.
 */
export const PROFILE_PICTURE_CHOSEN_MAX_BYTES = 20 * 1024 * 1024;
/** The side of the square the browser draws and sends, in pixels. Twice the kept picture, so the server makes it smaller once. */
export const PROFILE_PICTURE_SENT_PX = 512;
/**
 * The largest picture the server reads, in bytes: 2 MB. A square of PROFILE_PICTURE_SENT_PX pixels with nothing
 * lost in it is under 1 MB, so this is twice what the site's own page sends.
 */
export const PROFILE_PICTURE_MAX_BYTES = 2 * 1024 * 1024;
/** The most pixels along either side of a picture the server reads. More is refused before it is opened whole. */
export const PROFILE_PICTURE_MAX_SIDE_PX = 4096;
/**
 * The side of the one square picture that is kept, in pixels. The largest a picture is drawn is
 * PROFILE_PICTURE_SHOWN_PX, so this is sharp on a screen with three pixels to the point.
 */
export const PROFILE_PICTURE_PX = 256;
/** The quality the kept picture is written at, as WebP, from 1 to 100. A kept picture is about 10 KB. */
export const PROFILE_PICTURE_QUALITY = 82;
/**
 * The largest kept picture, in bytes. A square of PROFILE_PICTURE_PX pixels at PROFILE_PICTURE_QUALITY never
 * gets near it. The database checks it too (profile_pictures_image_size in db/migrations/00014_profile_pictures.sql).
 */
export const PROFILE_PICTURE_KEPT_MAX_BYTES = 131_072;
/** The side of the picture where a person adds or changes it, in pixels: on the welcome step and on Account. */
export const PROFILE_PICTURE_SHOWN_PX = 72;
/** The side of the square a person frames their picture in, in pixels. It fits the narrowest phone. */
export const PROFILE_PICTURE_FRAME_PX = 240;
/** How far in a person can zoom while framing: the shorter side of their file fills the square this many times over. */
export const PROFILE_PICTURE_ZOOM_MAX = 4;
/** How much one press of an arrow key moves the picture in its frame, as a share of the frame. */
export const PROFILE_PICTURE_KEY_STEP = 0.04;
/**
 * How long a browser may keep a person's picture without asking again, in seconds: a week. The address of a
 * picture changes whenever the picture does, so a kept one is never out of date. Only the reader's own browser
 * may keep it, because who may be shown a picture depends on who asks.
 */
export const PROFILE_PICTURE_CACHE_SECONDS = 7 * 24 * 60 * 60;

/** How many of a person's newest logs lead their profile, as one row of posters. */
export const PROFILE_RECENT_LOGS = 5;
/** How many films of Want to watch the profile shows as one row. The rest are on the list's own screen. */
export const PROFILE_SAVED_SHOWN = 5;
/** How many lists the profile shows before "Show all": on a wide screen, and on a phone. */
export const PROFILE_LISTS_SHOWN = 4;
export const PROFILE_LISTS_SHOWN_PHONE = 3;
/** How many years "Your log" shows on the profile, newest first, before "Earlier years": two rows on a wide screen. */
export const PROFILE_LOG_YEARS_SHOWN = 8;

// Another person's profile (#297).
/** How many of a person's reviews their profile shows before "Show more". */
export const PERSON_REVIEWS_SHOWN = 3;
/** How many logs one page of another person's log holds, on the screen and from GET /people/:username/logs. */
export const PERSON_LOGS_PAGE_SIZE = 50;

// "You and them" on another person's profile (#297), from GET /people/:username/shared.
/** A rating this high or higher from both people puts a film under "Both loved", and from them alone under "loved, new to you". */
export const SHARED_LOVED_MIN_RATING = 4;
/** Two ratings this many stars apart or more put a film under "You disagree on". */
export const SHARED_DISAGREE_MIN_STARS = 2;
/** How many films a shelf is given at most (one line of posters on the widest screen), and how many "You disagree on" lists. */
export const SHARED_SHELF_FILMS = 7;
export const SHARED_DISAGREE_SHOWN = 3;
/** With this many films in common or fewer, they are all listed as rows, and there are no shelves of them. */
export const SHARED_FEW_FILMS = 4;
/** How many films one page of everything both rated holds, and the most pages there can be. */
export const SHARED_PAGE_SIZE = 48;
export const SHARED_MAX_PAGES = Math.ceil(LOGS_MAX / SHARED_PAGE_SIZE);

// The People page (#297) and the search for a person (#290).
/** A search for a person starts at this many characters, not counting an "@" in front. */
export const PEOPLE_SEARCH_MIN_CHARS = 2;
/** The most characters a search for a person takes. Nothing longer could start a name. */
export const PEOPLE_SEARCH_MAX_CHARS = DISPLAY_NAME_MAX_CHARS;
/** How many people one page of a search holds, and the most pages one search gives. */
export const PEOPLE_SEARCH_PAGE_SIZE = 8;
export const PEOPLE_SEARCH_MAX_PAGES = 5;
/** How many of the people a person follows the People page names beside "Lately", before "Show all". */
export const PEOPLE_NAMES_SHOWN = 30;
/**
 * Everyone on Halation, on the People page (#367). A reader who follows nobody is shown the newest this many
 * people there, and the list of everyone holds this many a page, for at most this many pages. Two hundred pages
 * is 4,800 people, far past the beta: past that the list needs another way through it (docs/LATER.md).
 */
export const EVERYONE_ON_PEOPLE_SHOWN = 6;
export const EVERYONE_PAGE_SIZE = 24;
export const EVERYONE_MAX_PAGES = 200;
/** How many watches one page of "Lately" holds, on the screen and from GET /people/lately. */
export const LATELY_PAGE_SIZE = 12;
/** How many of those watches the home page shows: one line of posters on a wide screen. */
export const HOME_FRIENDS_SHOWN = 7;
/** "Because you loved": the rating a person gave a film for it to lead a group, and the least another person gave it to be in one. */
export const THROUGH_FILM_YOUR_MIN_RATING = 5;
export const THROUGH_FILM_THEIR_MIN_RATING = 4.5;
/** How many of a person's loved films are tried, newest first, for how many groups at most, of how many people each. */
export const THROUGH_FILM_FILMS_TRIED = 4;
export const THROUGH_FILM_GROUPS_SHOWN = 2;
export const THROUGH_FILM_PEOPLE_SHOWN = 3;
/** The newest logs of one film that are read to find those people. Nothing past them is looked at. */
export const THROUGH_FILM_LOGS_READ = 40;
/** "Written this week": how many days back a film was watched, how many reviews are shown, one a person, out of how many read. */
export const WRITTEN_THIS_WEEK_DAYS = 7;
export const WRITTEN_THIS_WEEK_SHOWN = 4;
export const WRITTEN_THIS_WEEK_READ = 40;

/** When a random username such as "grainy_projector" is taken, it gets a number between these two at the end. */
export const RANDOM_USERNAME_NUMBER_MIN = 10;
export const RANDOM_USERNAME_NUMBER_MAX = 99;

/**
 * How many random usernames the server tries for one person. There are 1,554 plain ones and 139,860 with a number.
 * When most are taken, add words in lib/profile/random-username.ts.
 */
export const RANDOM_USERNAME_MAX_TRIES = 10;

/** Many copies of the server share one database, so each opens only a few connections, and closes an idle one. */
export const DATABASE_MAX_CONNECTIONS = 3;
export const DATABASE_IDLE_SECONDS = 20;

/** How many seconds to wait for a connection, and for an answer, before telling the person it failed. */
export const DATABASE_CONNECT_SECONDS = 5;
export const DATABASE_QUERY_SECONDS = 8;

/** How many seconds to wait after a failed connection. Short, so the site works again soon after the database does. */
export const DATABASE_RECONNECT_SECONDS = 0.5;

/**
 * Rate limits (lib/limits): how many times one person may do a thing in a stretch of seconds. A person is counted
 * by their account, and a visitor who is not signed in by their network address. The counts are kept in the
 * database, because the copies of the server share nothing else.
 *
 * A stretch starts with the first request and ends `seconds` later, when the count starts again. So a burst can be
 * twice `max` across the end of one stretch and the start of the next, and every number here is sized with that in mind.
 * Each one is far above what a person does by hand, and low enough that one account or one address cannot use up
 * what the whole site shares: TMDB answers about 40 questions a second for all of us.
 *
 * A new limit is one line here and one line in its route. See "Rate limits" in CONTRIBUTING.md.
 */
export const RATE_LIMITS = {
  /**
   * Signing in or creating an account with an email, and coming back from Google or a confirmation link, by network
   * address. Supabase has its own limits on passwords and emails, so this only stops a flood from one address.
   * An address can be a whole campus, so it is not tight.
   */
  "sign-in": { max: 60, seconds: 10 * 60 },
  /**
   * Asking for a "forgot password" email, by network address. Every one may send an email, and an address can be a
   * whole campus, so it is more than one person needs and far fewer than a script that tries a list of emails.
   */
  "password-reset-address": { max: 20, seconds: HOUR },
  /**
   * Asking for a "forgot password" email, for each email typed, whether or not it has an account: it is counted
   * under a hash of the email. A person who did not get the first one asks once or twice more, and nobody's inbox
   * can be filled by someone else.
   */
  "password-reset-email": { max: 3, seconds: HOUR },
  /**
   * Setting a new password after opening the emailed link, by network address and again by person. A person
   * does it once, and a few more times when a password is refused.
   */
  "password-set": { max: 10, seconds: 10 * 60 },
  /**
   * Changing the password from Account, by network address and again by person. Each try checks the current
   * password, so this is also how many guesses at it a browser left signed in gets.
   */
  "password-change": { max: 5, seconds: 10 * 60 },
  /** Reading your own logs and profile. A full log is LOGS_MAX / LOGS_API_PAGE_SIZE = 40 pages, read up to twice per page load. */
  "me-read": { max: 600, seconds: 60 },
  /**
   * Reading other people's reviews: a page of a film's, or one by its id. A count of its own, so reading reviews
   * never uses up what reading your own log needs. Two a second is more than a person turns pages, and at
   * REVIEWS_PAGE_SIZE reviews a page it keeps one account from copying the site's reviews out quickly.
   */
  "reviews-read": { max: 120, seconds: 60 },
  /**
   * Reading what another person shows: one list by its id, a page of a person's public lists, their favourites,
   * a page of their log or of their reviews, and their profile page itself, which counts once however much it
   * draws. A count of its own, so reading other people never uses up what reading your own account needs.
   * Two a second is more than a person opens profiles and lists, and it keeps one account from trying list ids
   * or usernames quickly to see which exist.
   */
  "people-read": { max: 120, seconds: 60 },
  /**
   * "You and them": what the asker and one other person both rated. A count of its own, because each answer reads
   * every rated log of both people, which is far more work than a page of a log. One a second is more than a
   * person opens profiles and turns pages of "All", and it keeps one account from comparing itself with everyone.
   */
  "people-shared": { max: 60, seconds: 60 },
  /**
   * Opening the public parts of a person's profile, or one of their public lists, without an account (#297), by
   * network address: the page counts once however much it draws. A count of its own, so a visitor never uses up
   * what signing in needs. One a second is more than a person follows links, an address can be a whole campus,
   * and it keeps one address from trying usernames quickly or copying the public pages out.
   */
  "people-read-signed-out": { max: 60, seconds: 60 },
  /**
   * Reporting a review or a person. Reporting is rare, and a person can only have REPORTS_OPEN_MAX reports open,
   * so this is that many and half again in an hour: enough to fill the list and send some of them twice, and
   * few enough that the route cannot be asked over and over to find out what it answers.
   */
  "reports-write": { max: REPORTS_OPEN_MAX + REPORTS_OPEN_MAX / 2, seconds: HOUR },
  /**
   * Sending a message with "Report a problem". A person who meets several problems in one sitting sends a handful,
   * so ten in an hour never stops them, and it keeps one account from filling the list the admins read.
   */
  "feedback-write": { max: 10, seconds: HOUR },
  /**
   * Everything under /api/v1/admin, as one count for each admin, taken only once the route knows the person is
   * an admin. An admin working through a page of ADMIN_REPORTS_PAGE_SIZE reports makes two or three requests
   * for each, so this is far more than a person does. It is here to stop a script that runs away or an admin's
   * sign-in in the wrong hands, not to slow an admin down.
   */
  "admin": { max: 300, seconds: 60 },
  /** Adding, changing or removing one log, and checking one on a copy with no database. One a second, kept up for a minute. */
  "logs-write": { max: 60, seconds: 60 },
  /**
   * Batch requests: an import, its undo, and moving a browser's logs to the account. A full log is
   * LOGS_MAX / LOG_BATCH_MAX = 400 requests. This lets a person import a full log, undo it and import it again
   * within the hour. An import of 5,000 logs is 100 requests.
   */
  "logs-batch": { max: 3 * Math.ceil(LOGS_MAX / LOG_BATCH_MAX), seconds: HOUR },
  /**
   * Saving one film to Want to watch, or taking one off. Two a second, kept up for a minute: a person going down a
   * crew member's films and saving many of them stays well under it.
   */
  "saved-write": { max: 120, seconds: 60 },
  /**
   * Want to watch in batches: an import, its undo, and moving a browser's list to the account. A full list is
   * SAVED_FILMS_MAX / SAVED_BATCH_MAX = 10 requests, so this lets a person do each of those twice within the hour.
   * The films a batch would fetch from TMDB are counted toward "films-fetch" as well.
   */
  "saved-batch": { max: 6 * Math.ceil(SAVED_FILMS_MAX / SAVED_BATCH_MAX), seconds: HOUR },
  /**
   * Keeping what an import added, so it can be undone from any browser, and forgetting it once it is undone. An
   * import sends it once or twice and an undo once. A film that was set aside and is then found by hand sends it
   * again, so this is five a minute kept up for an hour, and each may be as large as IMPORT_RECORD_MAX_BYTES.
   */
  "import-record-write": { max: 300, seconds: HOUR },
  /**
   * Following and unfollowing. One a second, kept up for a minute. Following is done by hand, one person at a
   * time, and this keeps a script from following and unfollowing the whole site to see what the route answers.
   */
  "follows-write": { max: 60, seconds: 60 },
  /**
   * Blocking and unblocking. One every two seconds, kept up for a minute. Blocking is done by hand, one person at
   * a time, and this keeps a script from blocking usernames one after another to see what the route answers.
   */
  "blocks-write": { max: 30, seconds: 60 },
  /**
   * Searching for a person by name or username. A person typing pauses SEARCH_TYPING_PAUSE_MS before each one, so
   * this is the same number as the film search. It is one read of our own database, and at PEOPLE_SEARCH_PAGE_SIZE
   * people a page it keeps one account from listing everyone on the site quickly.
   */
  "people-search": { max: 100, seconds: 60 },
  /**
   * A page of everyone on Halation. One read of our own database, like the search, and a person presses "Show
   * more" far less often than they type, so one a second is plenty.
   */
  "people-everyone": { max: 60, seconds: 60 },
  /**
   * Making, changing and deleting a list, and setting a list's films. Every move of a film in a list is one
   * request that carries the whole list, so this is two a second, kept up for a minute: more than a person
   * reordering by hand, and an import of LISTS_MAX lists is two requests for each.
   */
  "lists-write": { max: 120, seconds: 60 },
  /**
   * Setting favourites. Every film added, removed or moved is one request that carries the whole row. One a
   * second, kept up for a minute, is more than a person arranging FAVOURITES_MAX posters by hand.
   */
  "favourites-write": { max: 60, seconds: 60 },
  /**
   * Setting double bills. Every bill made, changed, removed or moved is one request that carries all of them, as
   * for favourites. One a second, kept up for a minute, is more than a person arranging DOUBLE_BILLS_MAX bills by hand.
   */
  "double-bills-write": { max: 60, seconds: 60 },
  /**
   * Keeping the record: a call made, changed or taken back, and a call settled by a rating. Each is one request
   * of at most RECORD_BATCH_MAX entries. Two a second, kept up for a minute: a person dragging the stars of a call
   * about stays under it, and a file that settles every open call of a full record is RECORD_MAX / RECORD_BATCH_MAX
   * = 10 requests.
   */
  "record-write": { max: 120, seconds: 60 },
  /**
   * Asking for the director and running time of the films on a person's double bills (/api/v1/films/details).
   * A profile asks once for each film and then keeps the answer, so a visit is one request at most, and two with
   * "Show all". One a second, kept up for a minute, is far more than that. The films a request would fetch from
   * TMDB are counted toward "films-fetch" as well.
   */
  "film-details": { max: 60, seconds: 60 },
  /**
   * Films the site fetches from TMDB because a log, a film saved to Want to watch, a film put in a list, a favourite, a double bill or a call names one we do not have (lib/films/quick.ts). Counted in films,
   * not requests: a batch can name LOG_BATCH_MAX new ones. A person's whole log cannot name more than LOGS_MAX films,
   * so nobody importing a real history reaches it, and a film we already have costs nothing. At the limit one
   * account asks TMDB under six questions a second, averaged over the hour.
   */
  "films-fetch": { max: LOGS_MAX, seconds: HOUR },
  /**
   * The Everyone score the log window shows after a save (everyoneAfterSaving in lib/logs/actions.ts). It is asked
   * once for each log saved, so it has the same number as saving one.
   */
  "score-after-save": { max: 60, seconds: 60 },
  /**
   * The row that joins "Seen any of these?" after a rating (relatedRowFor in lib/home/seen-actions.ts). It is asked
   * once for a film rated there, and a new answer is up to three questions to TMDB, so it has the same number as
   * saving a log.
   */
  "seen-related": { max: 60, seconds: 60 },
  /**
   * Review checks for one person's reviews (lib/reviews/check). Each is one question to a model, which costs
   * money. REVIEW_CHECK_PERSON_DAILY_MAX in a day: room for a file's reviews published at once. Over this the
   * review is saved as always and marked "not checked", and it is asked about again when there is room.
   */
  "review-check": { max: REVIEW_CHECK_PERSON_DAILY_MAX, seconds: DAY },
  /** Review checks across everyone: one count for the whole site, REVIEW_CHECK_DAILY_MAX in a day. */
  "review-check-all": { max: REVIEW_CHECK_DAILY_MAX, seconds: DAY },
  /** Saving a profile, and "Do this later" on the welcome step. Each can take a username somebody else then cannot have. */
  "profile-write": { max: 20, seconds: 10 * 60 },
  /**
   * Saving or removing a profile picture (#371). Each save makes the server open a picture and write a new one,
   * which is more work than any other write a person sends. Ten in ten minutes is more than a person who is
   * choosing between a few pictures needs.
   */
  "picture-write": { max: 10, seconds: 10 * 60 },
  /**
   * Reading people's pictures, signed in. A count of its own, because one page asks for a picture for each person
   * it names: a page of everyone on Halation is EVERYONE_PAGE_SIZE of them, and "Show more" asks for as many
   * again. A browser keeps each one for PROFILE_PICTURE_CACHE_SECONDS, so only new ones are asked for.
   */
  "picture-read": { max: 1200, seconds: 60 },
  /**
   * Reading the picture on a person's public page without an account, by network address. A public page shows one
   * picture, an address can be a whole campus, and this keeps one address from trying usernames quickly.
   */
  "picture-read-signed-out": { max: 120, seconds: 60 },
  /**
   * Film searches, in the log window, a film picker and an import's unmatched films. A person typing pauses
   * SEARCH_TYPING_PAUSE_MS before each one, and a new search is up to SEARCH_DIRECTORS_MAX + 2 questions to TMDB,
   * so at the limit one person asks TMDB under seven questions a second.
   */
  search: { max: 100, seconds: 60 },
  /**
   * Films matched to TMDB for an import, counted in films. Each is one or two questions to TMDB. Twice LOGS_MAX
   * lets a person match the largest history twice in an hour.
   */
  "import-match": { max: 2 * LOGS_MAX, seconds: HOUR },
  /**
   * The taste read's lookup, the one a visitor without an account may make, by network address. One request is
   * one file chosen and up to TASTE_READ_LOOKUP_MAX searches of TMDB.
   */
  "taste-read": { max: 30, seconds: 10 * 60 },
  /**
   * What films usually get, for the site's guess, counted in films. One request is up to GUESS_RATINGS_READ films,
   * and it is asked again only when the person's ratings change.
   */
  "usual-ratings": { max: 30 * GUESS_RATINGS_READ, seconds: 10 * 60 },
  /**
   * Reading poster colours and Wikidata's facts for the films on a person's "You on film" card (lib/card/fill.ts),
   * counted in views of their own profile, and of another person's profile that has a card (lib/card/visitor.ts). Each view reads at most CARD_FILL_POSTERS_PER_VIEW posters and asks
   * Wikidata CARD_FILL_FACTS_PER_VIEW / WIKIDATA_IDS_PER_REQUEST times, so at the limit one person asks Wikidata
   * under ten times a minute, which is what it allows a visitor.
   */
  "card-fill": { max: 4, seconds: 60 },
} as const;

/**
 * When the database cannot keep count, a copy of the server stops asking it for this many seconds, so a database
 * that is down does not also make every request wait for it. Until then nothing is limited on that copy.
 */
export const RATE_LIMIT_PAUSE_SECONDS = 30;

/** Counts that have ended are deleted on about one request in this many, at most this many rows at a time. */
export const RATE_LIMIT_SWEEP_ONE_IN = 100;
export const RATE_LIMIT_SWEEP_ROWS = 1_000;

/** Where the site lives, as a person would type it. It is printed on the history picture. */
export const APP_ADDRESS = "halation-pi.vercel.app";

/**
 * "Save as a picture" under the history figures: the PNG a person gets. It is four wide by five tall, which most
 * feeds show whole. Every size is in the picture's own pixels.
 */
export const HISTORY_PICTURE_FILE_NAME = "halation-history.png";
export const HISTORY_PICTURE_WIDTH = 1080;
export const HISTORY_PICTURE_HEIGHT = 1350;
/** The empty edge on every side. */
export const HISTORY_PICTURE_MARGIN = 96;
/** The picture's type sizes: the film count, the other figures, the heading and the site name, and everything else. */
export const HISTORY_PICTURE_TYPE = { count: 184, figure: 64, heading: 36, text: 28 } as const;
/** The most rows the decade chart has. With more decades than this, the oldest share one "Before" row. */
export const HISTORY_PICTURE_DECADES_MAX = 10;
/** The tallest a decade row gets, and how thick its bar is. Rows get shorter to fit when there are many. */
export const HISTORY_PICTURE_ROW_MAX_HEIGHT = 52;
export const HISTORY_PICTURE_BAR_HEIGHT = 14;

/**
 * "You on film" (#188): the card on a person's own profile, printed from their log. One line of light for each
 * film, in order of release. The rules are in lib/card. Every number here is a starting guess.
 */

/** A person needs this many finished films before there is a card. With fewer the strip is a handful of wide blocks. */
export const CARD_MIN_FILMS = 10;

/**
 * The shape of the strip, as width over height. The same for everyone: the approved design took it from the
 * person's commonest aspect ratio, and we know the aspect ratio of only about two films in three (see the pull
 * request for #188), so that rule was dropped. At 2 the strip is as wide as the card allows, and leaves room above
 * it for two rows of captions and, when a decade is open, its year marks.
 */
export const CARD_FRAME_RATIO = 2;

/**
 * A log with more films than this is a large log: every film is drawn faintly, and the highest rated stand over
 * them as separate bright lines. It is how many lines can each be 1.5 pixels wide on a phone 390 pixels across.
 */
export const CARD_LARGE_LOG_OVER_FILMS = 215;

/** How many films are named on the front of the card. */
export const CARD_CAPTIONS_MAX = 2;

/** The lowest rated film is only named when it is rated this low or lower. */
export const CARD_LOW_CAPTION_MAX_RATING = 2.5;

/** A film counts as far from a person's usual years when it is at least this many years from their middle film. */
export const CARD_FAR_CAPTION_MIN_YEARS = 15;

/** How many colours stand as squares by the name: the ones that come up most among the person's films. */
export const CARD_SWATCHES = 3;

/** How many sentences the front of the card carries: the leading one and the rows under it. */
export const CARD_FRONT_FINDINGS = 4;

/** A director is named only with at least this many films in the log, and more than any other director. */
export const CARD_DIRECTOR_MIN_FILMS = 3;

/** A cinematographer is named only with at least this many films in the log, for at least this many directors. */
export const CARD_CREW_MIN_FILMS = 3;
export const CARD_CREW_MIN_DIRECTORS = 2;

/** Black and white is a finding when it is at least this share (0 to 1) of the films whose colour we know, and this many films. */
export const CARD_BW_MIN_SHARE = 0.15;
export const CARD_BW_MIN_FILMS = 3;

/** A decade is named only with at least this many films, and more than any other decade. */
export const CARD_DECADE_MIN_FILMS = 3;

/** Countries are counted only when the log has films from at least this many. */
export const CARD_COUNTRIES_MIN = 3;

/** The chart of ratings on the back needs this many rated films. */
export const CARD_RATINGS_MIN_RATED = 5;

/** A finding on the back names at most this many films as its proof, and only as many as fit in this many characters. */
export const CARD_PROOF_FILMS = 3;
export const CARD_PROOF_MAX_CHARS = 54;

/**
 * Films saved in a hurry for an import have no poster colour and nothing from Wikidata (lib/films/quick.ts).
 * Each time a person opens their own profile, at most this many of their films get a poster colour, a few at the
 * same moment, and at most this many are asked of Wikidata, for no longer than the budget in milliseconds.
 */
export const CARD_FILL_POSTERS_PER_VIEW = 240;
export const CARD_FILL_POSTERS_AT_ONCE = 8;
export const CARD_FILL_FACTS_PER_VIEW = 2 * WIKIDATA_IDS_PER_REQUEST;
export const CARD_FILL_BUDGET_MS = 8_000;

/**
 * An import reads the poster colours of the films in each batch of logs, after the batch has been answered, so the
 * card is in colour the first time it is opened (lib/card/fill.ts). It stops after this many milliseconds. A full
 * batch of LOG_BATCH_MAX small posters, CARD_FILL_POSTERS_AT_ONCE at the same moment, takes about a second. What is
 * left is read when a profile is opened.
 */
export const IMPORT_COLOURS_BUDGET_MS = 3_000;

/** "Save as a picture" under the card: the PNG a person gets, four wide by five tall like the history picture. */
export const CARD_PICTURE_FILE_NAME = "halation-you-on-film.png";
export const CARD_PICTURE_WIDTH = 1080;
export const CARD_PICTURE_HEIGHT = 1350;

/** When a decade is open, each film's title is set along its line. The line is lit so the title has at least this contrast: what small text needs. */
export const CARD_TITLE_MIN_CONTRAST = 4.5;

/**
 * Halation on the card (#287): the light a line throws, shown only where the person's light is. At rest no line
 * glows. Each rated line has one number, g, from its rating: the floor for half a star, 1 for five stars, on this
 * curve. An unrated line throws none. lib/card/glow.ts does the sums.
 */
export const CARD_GLOW_FLOOR = 0.12;
export const CARD_GLOW_CURVE = 1.6;

/** How strong a line's glow is under the light, from 0 to 1: the base, and this much more times g squared. */
export const CARD_GLOW_ALPHA_BASE = 0.06;
export const CARD_GLOW_ALPHA_MORE = 0.6;

/** How far a line's glow spreads, as a share of the strip's height: the base, and this much more times g. */
export const CARD_GLOW_BLUR_BASE = 0.08;
export const CARD_GLOW_BLUR_MORE = 0.3;

/** A five also has a tight core in a paler step of its own colour: how strong, and how far it spreads. */
export const CARD_GLOW_CORE_ALPHA = 0.55;
export const CARD_GLOW_CORE_BLUR = 0.1;

/** Up to this many fives each glow in full. With more, each glows less, and never less than the floor. */
export const CARD_GLOW_FIVES_IN_FULL = 5;
export const CARD_GLOW_FIVES_FLOOR = 0.42;

/** How far from the light halation still shows, in hundredths of the card's width. It is strongest at the light and gone here. */
export const CARD_LIGHT_REACH = 34;

/** The card's small text is never smaller than this on a narrow card, in pixels. */
export const CARD_SMALL_TEXT_MIN_PX = 12;

/**
 * An opened decade: every line is one width with one gap. The width is this share of the strip's width, kept
 * between these pixel sizes, and a card narrower than the phone width gets the phone's sizes.
 */
export const CARD_OPEN_SLOT_SHARE = 1 / 15;
export const CARD_OPEN_SLOT_MIN_PX = 30;
export const CARD_OPEN_SLOT_MAX_PX = 40;
export const CARD_OPEN_GAP_PX = 3;
export const CARD_OPEN_PHONE_UNDER_PX = 420;
export const CARD_OPEN_PHONE_SLOT_PX = 27;
export const CARD_OPEN_PHONE_GAP_PX = 2;

/**
 * The first-time reveal before the card (#287). A phone gets the contact sheet. A screen narrower than this, in
 * pixels, counts as a phone.
 */
export const REVEAL_SLIT_MIN_WIDTH = 700;
/**
 * The reveal a laptop or a wider screen gets (#319): "sheet" is the contact sheet, the same one phones get, and
 * "slit" is the slit-scan. Nothing plays the slit-scan while this says "sheet".
 */
export const REVEAL_ON_WIDE_SCREENS: "slit" | "sheet" = "sheet";

/** How long each reveal runs, in seconds, and how long its last part takes to settle into the card. */
export const REVEAL_SLIT_SECONDS = 12;
/**
 * How uneven the slit-scan's poster may be from top to bottom, as a share of full brightness, before it is shown
 * dimmer. Its streaks run past the eye, and a poster that is part white and part black would otherwise pulse.
 */
export const REVEAL_SLIT_POSTER_UNEVEN_MAX = 0.34;
export const REVEAL_SHEET_SECONDS = 10.2;
export const REVEAL_SETTLE_SECONDS = 1.3;

/**
 * The slit-scan is tried on the graphics card before it plays. If one frame of it takes longer than this many
 * milliseconds even at its smallest size, the contact sheet plays instead.
 */
export const REVEAL_SLIT_TRIAL_MAX_MS = 14;

/**
 * While the slit-scan plays, a frame slower than this many milliseconds is a slow one. When most frames are slow
 * the picture is made smaller, down to this share of the screen, and if they stay slow for this many seconds at
 * the smallest size the reveal ends on the card.
 */
export const REVEAL_SLOW_FRAME_MS = 21;
export const REVEAL_SLIT_SMALLEST_SHARE = 0.34;
export const REVEAL_GIVE_UP_AFTER_SECONDS = 0.75;

/** The contact sheet draws real posters only in frames at least this many pixels wide. Smaller frames are colour tiles. */
export const REVEAL_POSTER_MIN_CELL_PX = 24;

/** Posters for the reveal are fetched this many at the same moment, and the reveal waits no longer than this for them. */
export const REVEAL_POSTERS_AT_ONCE = 8;
export const REVEAL_POSTER_WAIT_MS = 1_200;

/**
 * Home for a new account (#336): "Seen any of these?", a page of films a person is likely to have seen, where
 * rating one is their first log. lib/home/which.ts decides who gets it, and lib/home/seen-source.ts fills it.
 *
 * A signed-in person gets it as their home page until they have logged CARD_MIN_FILMS films, picked there or
 * imported. From then on home is their own page (#345, below), and this one stays at /seen.
 */

/**
 * Home once a person has logged films (#345): the carousel, then layers drawn from their own log
 * (lib/home/personal.ts chooses them, lib/home/personal-source.ts fills them, lib/home/reasons.ts words them).
 *
 * From this many follows the page also has "Watched by people you follow" and "What they wrote".
 */
export const HOME_FOLLOWS_LAYERS_FROM = 1;

/**
 * The carousel on that page is the same for everyone. It shows the films most logged on the site once at least
 * HOME_CAROUSEL_SIZE films were each watched by HOME_MOST_WATCHED_MIN_PEOPLE different people in the last
 * HOME_MOST_WATCHED_DAYS days. Until then it is the list kept by hand (FIRST_VISIT_FILMS).
 *
 * - Seven days, because the heading says "this week", and it goes by the day a film was watched: a history
 *   brought in from a file is years of logs made in one minute.
 * - Three people a film, because with fewer "most watched" is one person's week, and one account, or two
 *   friends, could put a film in front of everybody.
 * - A full carousel of such films, because half a carousel of them reads as a site nobody uses.
 *
 * It counts people who logged a film, never ratings, so it cannot be used to push a score. A log kept "only me"
 * is not counted.
 */
export const HOME_MOST_WATCHED_DAYS = 7;
export const HOME_MOST_WATCHED_MIN_PEOPLE = 3;

/**
 * A layer of posters on that page holds this many films, one line on a wide screen, and one that would hold
 * fewer than the least is left out: three posters still read as a row on a phone, and two do not.
 */
export const PERSONAL_ROW_SIZE = FILMS_ROW_SIZE;
export const PERSONAL_LAYER_MIN_FILMS = 3;

/**
 * What it takes for a director or a cinematographer to have a layer: this many films of theirs that the person
 * finished and rated PERSONAL_LIKED_MIN_RATING or more, or a single one rated PERSONAL_ALONE_RATING. One film at
 * four stars is a film they liked, not yet a person they follow, and a low rating is never a reason.
 * "One left" asks for this many of the director's features logged, at any rating, or one at PERSONAL_ALONE_RATING.
 * The half of a double bill a person has seen must be rated PERSONAL_LIKED_MIN_RATING or more.
 */
export const PERSONAL_EVIDENCE_MIN_FILMS = 2;
export const PERSONAL_LIKED_MIN_RATING = LOVED_MIN_RATING;
export const PERSONAL_ALONE_RATING = 5;

/**
 * How many directors, and how many cinematographers, are tried for one person's page on one day: the first
 * with enough films left to show gets the layer, and the ones after it are not asked about. Each one tried is
 * one question to TMDB for their films and one for each of PERSONAL_FILMS_CHECKED films, kept for a day.
 */
export const PERSONAL_PEOPLE_TRIED = 3;

/**
 * What "More from" and "Shot by" count as a film to put forward, and how many of a person's films are looked at.
 *
 * A film runs at least PERSONAL_FEATURE_MIN_MINUTES. That is longer than FEATURE_MIN_MINUTES, the line archives
 * draw at 40: a row that says "more from" someone should hold films to sit down to, and at 40 a director's
 * commercials are out but the 56-minute cut of one part of an anthology is still in. An hour leaves it out.
 * A film with more than FEATURE_MAX_DIRECTORS directors is out as well: it is a film of parts by several people.
 *
 * A list of a person's films gives neither the running time nor the directors, so each film is asked about once,
 * kept for a day and shared by everyone. PERSONAL_FILMS_CHECKED is how many of the best known films not in the
 * log are asked about for one person: enough for a row and its turning over, and a bound on the questions.
 */
export const PERSONAL_FEATURE_MIN_MINUTES = 60;
export const PERSONAL_FILMS_CHECKED = 12;

/**
 * How many directors are checked for "One left" on one day. Each costs a question for their films and one for
 * each film, FILMS_DIRECTOR_CHECKED at most, all kept for a day and shared by everyone, so this stays small.
 * A director with more films than FILMS_DIRECTOR_CHECKED is never checked: the page could not say "all but one".
 */
export const PERSONAL_ONE_LEFT_TRIED = 3;

/** How many half-seen double bills are looked up on one day. The first that can be shown gets the layer. */
export const PERSONAL_BILLS_TRIED = 2;

/**
 * "The years you watch most" is the run of at most this many years in a row that holds the most of a person's
 * films. Four, because a run that short is a time in film a person can name, and a decade is most of anyone's log.
 */
export const PERSONAL_YEARS_SPAN = 4;

/**
 * The share of a person's films the run of years has to hold before the layer is shown. Two films of ten in
 * four years is chance, not a time they keep going back to. A third, because a log spread evenly over fifty
 * years puts under a tenth in any four, so a third says something about the person. A layer under it is left out.
 */
export const PERSONAL_YEARS_MIN_SHARE = 1 / 3;

/**
 * What the years layer puts forward: the best rated films of those years, not the most seen, among films with
 * at least PERSONAL_YEARS_MIN_VOTES votes on TMDB. Under that, the top of "best rated" is films a few dozen
 * people voted on. It is the floor "Best rated" on Films uses.
 *
 * The films come first from the languages the person's own films of those years are in, where our database
 * knows the language: at most PERSONAL_YEARS_LANGUAGES of them, the one with the most films first. Each
 * language is one question to TMDB, kept for a day and shared, so the number is a bound on the questions. The
 * languages take turns, so one with many widely seen films does not fill the row.
 *
 * PERSONAL_YEARS_POOL is how many films the row turns over through: three rows. Further down a language's list
 * the films are no longer its best.
 */
export const PERSONAL_YEARS_MIN_VOTES = TMDB_RATED_MIN_VOTES;
export const PERSONAL_YEARS_LANGUAGES = 4;
export const PERSONAL_YEARS_POOL = 3 * PERSONAL_ROW_SIZE;

/**
 * "From [country]" is a row from the country a person's log leans to. Which country a film counts for is decided
 * in one place (countryOf in lib/home/personal.ts): a film counts for one country, the first our database lists.
 *
 * PERSONAL_COUNTRY_DEFAULT is the country that never gets the row, under each name our database may hold for it.
 * Most logs are mostly American films, so "From the United States" says nothing about the person. A film it
 * had any hand in counts for it, and so for no other country: TMDB lists France before the United States for
 * "Mulholland Drive", and the United Kingdom before it for "Inception".
 *
 * The country with the most of a person's films gets the row once it has PERSONAL_COUNTRY_MIN_FILMS of them and
 * PERSONAL_COUNTRY_MIN_SHARE of all their films. Three, because two films from one country is chance. A fifth,
 * because in a log like most people's no country but the default holds a tenth, so twice that is a lean.
 * The share is lower than PERSONAL_YEARS_MIN_SHARE because the default's films are in the whole it is a share of.
 */
export const PERSONAL_COUNTRY_DEFAULT: readonly string[] = ["United States", "United States of America"];
export const PERSONAL_COUNTRY_MIN_FILMS = 3;
export const PERSONAL_COUNTRY_MIN_SHARE = 1 / 5;

/**
 * What the country row puts forward: the best rated films from that country with PERSONAL_COUNTRY_MIN_VOTES votes
 * or more on TMDB, the floor the years use. PERSONAL_COUNTRY_PAGES pages of TMDB's list are read, one question
 * each, kept for a day and shared by everyone whose row is of that country. Two, because the films a person has
 * logged come off the top of the first. PERSONAL_COUNTRY_POOL is how many films the row turns over through.
 *
 * TMDB's list of a country's films does not say who else made a film or how many directed it, so the first
 * PERSONAL_COUNTRY_CHECKED not in the log are each asked about once, kept for a day and shared by everyone. A
 * row more than the pool, because some are dropped: a concert film, a film of parts, one the default made too.
 */
export const PERSONAL_COUNTRY_MIN_VOTES = TMDB_RATED_MIN_VOTES;
export const PERSONAL_COUNTRY_PAGES = 2;
export const PERSONAL_COUNTRY_POOL = 3 * PERSONAL_ROW_SIZE;
export const PERSONAL_COUNTRY_CHECKED = 4 * PERSONAL_ROW_SIZE;

/**
 * ANIMATED FILMS IN THE YEARS AND THE COUNTRY ROWS. TMDB's best rated films of Japan, and of many years, are
 * mostly animated, whoever is asking. A row holds animated films in the share the person's own films from that
 * country, or those years, are animated, and no more (animatedAtMost in lib/home/personal.ts): one animated film
 * of their three gives at most three of a row of seven, and none of theirs gives none.
 *
 * When that leaves less than a row, this many more pages of TMDB's list are read for films that are not
 * animated, one question each, before the row is left short or out.
 */
export const PERSONAL_ROW_MORE_PAGES = 1;

/**
 * "Written lately, across Halation": reviews of films watched in the last this many days, one a person, at most
 * this many, out of the newest this many read. Thirty days, because a young site has few reviews in a week.
 */
export const HOME_WRITTEN_LATELY_DAYS = 30;
export const HOME_WRITTEN_LATELY_SHOWN = 3;
export const HOME_WRITTEN_LATELY_READ = 40;

/** "What they wrote": the newest this many reviews by the people a person follows are read to find HOME_REVIEWS_SHOWN. */
export const HOME_FOLLOWED_REVIEWS_READ = 40;

/**
 * A row of that page holds at most this many films, and a row that would hold fewer than the least is left out:
 * nothing is added to fill it. A phone and a laptop show the first lines of a row, and "More" shows the rest.
 */
export const SEEN_ROW_SIZE = 21;
export const SEEN_ROW_MIN_FILMS = 6;

/**
 * The rows that come from TMDB take the most seen films of a span of years: this many pages of the list, each one
 * a request, of films with at least this many votes. Two pages leave enough once the films a row above already
 * shows, and the films the person has logged, are taken out.
 */
export const SEEN_LIST_PAGES = 2;
export const SEEN_MIN_VOTES = TMDB_RATED_MIN_VOTES;

/** "Since <year>" goes back this many years from the year of the visit. */
export const SEEN_RECENT_YEARS = 3;

/** The decades that have a row, each by its first year, in the page's order. */
export const SEEN_DECADES: readonly number[] = [2010, 2000, 1990, 1980];

/**
 * The two rows kept by hand, as TMDB ids. They are the films people who watch a lot of films tend to have seen
 * and a list of most seen films never leads with. Change them here. A film TMDB no longer has is left out.
 *
 * "The usual canon": the films that fill the polls. In rough order of how many people have seen each.
 */
export const SEEN_CANON: readonly number[] = [
  346, // Seven Samurai
  426, // Vertigo
  15, // Citizen Kane
  62, // 2001: A Space Odyssey
  289, // Casablanca
  1018, // Mulholland Drive
  843, // In the Mood for Love
  490, // The Seventh Seal
  599, // Sunset Boulevard
  872, // Singin' in the Rain
  5156, // Bicycle Thieves
  548, // Rashomon
  1398, // Stalker
  422, // 8½
  832, // M
  901, // City Lights
  797, // Persona
  147, // The 400 Blows
  655, // Paris, Texas
  11104, // Chungking Express
  925, // Do the Right Thing
  269, // Breathless
  439, // La Dolce Vita
  3112, // The Night of the Hunter
  18148, // Tokyo Story
  1396, // Mirror
  780, // The Passion of Joan of Arc
  895, // Andrei Rublev
  499, // Cléo from 5 to 7
  25538, // Yi Yi
  10227, // PlayTime
  20530, // Late Spring
  30017, // Close-Up
  15804, // A Brighter Summer Day
  44012, // Jeanne Dielman, 23, quai du Commerce, 1080 Bruxelles
  14626, // Beau Travail
];

/** "From the festivals": films since 2018 that opened at Cannes, Venice, Berlin, Sundance, Telluride or Toronto. Newest first. */
export const SEEN_FESTIVALS: readonly number[] = [
  1124566, // Sentimental Value
  1456349, // It Was Just an Accident
  1220564, // The Secret Agent
  1151272, // Sirāt
  1064213, // Anora
  933260, // The Substance
  549509, // The Brutalist
  1000837, // I'm Still Here
  1278263, // The Seed of the Sacred Fig
  927547, // All We Imagine as Light
  1028196, // Nickel Boys
  792307, // Poor Things
  915935, // Anatomy of a Fall
  467244, // The Zone of Interest
  666277, // Past Lives
  976893, // Perfect Days
  994108, // All of Us Strangers
  1050035, // Monster
  986280, // Fallen Leaves
  837335, // La Chimera
  1156125, // Evil Does Not Exist
  965150, // Aftersun
  674324, // The Banshees of Inisherin
  497828, // Triangle of Sadness
  705996, // Decision to Leave
  817758, // TÁR
  901563, // Close
  785398, // EO
  758866, // Drive My Car
  660120, // The Worst Person in the World
  600583, // The Power of the Dog
  630240, // Titane
  749004, // Petite Maman
  496243, // Parasite
  531428, // Portrait of a Lady on Fire
  473033, // Uncut Gems
  503919, // The Lighthouse
  519010, // Pain and Glory
  375262, // The Favourite
  426426, // Roma
  505192, // Shoplifters
  491584, // Burning
];

/**
 * After a person rates a film, a row that goes with it joins the page: more by its director, or, for a director
 * with fewer other films than the least, more from its year. A row holds at most this many films, and a film in
 * it needs at least SEEN_RELATED_MIN_VOTES votes on TMDB, so a director's shorts and student films stay out.
 * No more than SEEN_RELATED_MAX_ROWS rows join in one visit, and when the page is opened again the rows for the
 * SEEN_RELATED_FOR_NEWEST films logged last are already on it.
 */
export const SEEN_RELATED_ROW_SIZE = 14;
export const SEEN_RELATED_MIN_FILMS = 4;
export const SEEN_RELATED_MIN_VOTES = 50;
export const SEEN_RELATED_MAX_ROWS = 4;
export const SEEN_RELATED_FOR_NEWEST = 2;

/** How many films the search on that page offers at once. The log window's search has the rest. */
export const SEEN_SEARCH_SHOWN = 6;

/**
 * Stars chosen with the arrow keys pass over the ratings in between, so a rating is saved only once the keys have
 * been still for this many milliseconds. A star that is pressed is saved at once.
 */
export const SEEN_RATE_PAUSE_MS = 700;

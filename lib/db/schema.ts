// Written by "npm run db:types" from the SQL in db/migrations. Do not edit it by hand: run that again after a migration.
import { authUsers as users } from "drizzle-orm/supabase"
import { pgTable, index, foreignKey, check, text, uuid, timestamp, unique, integer, date, jsonb, boolean, numeric, uniqueIndex, primaryKey } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const invites = pgTable("invites", {
	code: text().primaryKey().notNull(),
	createdBy: uuid("created_by"),
	usedBy: uuid("used_by"),
	usedAt: timestamp("used_at", { withTimezone: true, mode: 'string' }),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("invites_created_by_idx").using("btree", table.createdBy.asc().nullsLast().op("uuid_ops")),
	index("invites_used_by_idx").using("btree", table.usedBy.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.createdBy],
			foreignColumns: [profiles.id],
			name: "invites_created_by_fkey"
		}).onDelete("set null"),
	foreignKey({
			columns: [table.usedBy],
			foreignColumns: [profiles.id],
			name: "invites_used_by_fkey"
		}).onDelete("set null"),
	check("invites_used_by_needs_used_at", sql`(used_by IS NULL) OR (used_at IS NOT NULL)`),
]);

export const films = pgTable("films", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	tmdbId: integer("tmdb_id"),
	title: text().notNull(),
	originalTitle: text("original_title"),
	year: integer(),
	releaseDate: date("release_date"),
	runtime: integer(),
	synopsis: text(),
	language: text(),
	countries: text().array().default([""]).notNull(),
	posterPath: text("poster_path"),
	backdropPath: text("backdrop_path"),
	accentHex: text("accent_hex"),
	facts: jsonb().default({}).notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	unique("films_tmdb_id_key").on(table.tmdbId),
]);

export const diaryEntries = pgTable("diary_entries", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	filmId: uuid("film_id").notNull(),
	watchedOn: date("watched_on"),
	rewatch: boolean().default(false).notNull(),
	howWatched: text("how_watched"),
	cut: text(),
	versionNote: text("version_note"),
	place: text(),
	watchedWith: text("watched_with"),
	didNotFinish: boolean("did_not_finish").default(false).notNull(),
	onlyMe: boolean("only_me").default(false).notNull(),
	rating: numeric(),
	note: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("diary_entries_film_id_idx").using("btree", table.filmId.asc().nullsLast().op("uuid_ops")),
	index("diary_entries_user_id_watched_on_idx").using("btree", table.userId.asc().nullsLast().op("date_ops"), table.watchedOn.desc().nullsFirst().op("date_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [profiles.id],
			name: "diary_entries_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.filmId],
			foreignColumns: [films.id],
			name: "diary_entries_film_id_fkey"
		}),
	check("diary_entries_rating_half_steps", sql`((rating >= 0.5) AND (rating <= (5)::numeric)) AND (mod(rating, 0.5) = (0)::numeric)`),
]);

export const reviews = pgTable("reviews", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	filmId: uuid("film_id").notNull(),
	body: text().notNull(),
	status: text().default('private').notNull(),
	spoilers: boolean().default(false).notNull(),
	publishedAt: timestamp("published_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("reviews_film_id_idx").using("btree", table.filmId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [profiles.id],
			name: "reviews_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.filmId],
			foreignColumns: [films.id],
			name: "reviews_film_id_fkey"
		}),
	unique("reviews_user_id_film_id_key").on(table.userId, table.filmId),
	check("reviews_status_known", sql`status = ANY (ARRAY['private'::text, 'published'::text, 'removed'::text])`),
	check("reviews_published_long_enough", sql`(status <> 'published'::text) OR (char_length(btrim(body, '	
                  　﻿'::text)) >= 200)`),
]);

export const reports = pgTable("reports", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	reporterId: uuid("reporter_id"),
	targetType: text("target_type").notNull(),
	targetId: uuid("target_id").notNull(),
	reason: text().notNull(),
	status: text().default('open').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("reports_reporter_id_idx").using("btree", table.reporterId.asc().nullsLast().op("uuid_ops")),
	index("reports_status_created_at_idx").using("btree", table.status.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.reporterId],
			foreignColumns: [profiles.id],
			name: "reports_reporter_id_fkey"
		}).onDelete("set null"),
	check("reports_target_type_known", sql`target_type = ANY (ARRAY['review'::text, 'person'::text])`),
	check("reports_status_known", sql`status = ANY (ARRAY['open'::text, 'closed'::text])`),
]);

export const imports = pgTable("imports", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: uuid("user_id").notNull(),
	status: text().default('waiting').notNull(),
	total: integer().default(0).notNull(),
	matched: integer().default(0).notNull(),
	unmatched: integer().default(0).notNull(),
	error: text(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("imports_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [profiles.id],
			name: "imports_user_id_fkey"
		}).onDelete("cascade"),
	check("imports_status_known", sql`status = ANY (ARRAY['waiting'::text, 'running'::text, 'done'::text, 'failed'::text])`),
]);

export const profiles = pgTable("profiles", {
	id: uuid().primaryKey().notNull(),
	username: text(),
	displayName: text("display_name"),
	about: text(),
	avatarUrl: text("avatar_url"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	pronouns: text(),
	link: text(),
	showCounts: boolean("show_counts").default(true).notNull(),
}, (table) => [
	uniqueIndex("profiles_username_key").using("btree", sql`lower(username)`),
	foreignKey({
			columns: [table.id],
			foreignColumns: [users.id],
			name: "profiles_id_fkey"
		}).onDelete("cascade"),
	check("profiles_username_allowed", sql`username ~ '^[a-z0-9_]{3,20}$'::text`),
]);

export const filmGenres = pgTable("film_genres", {
	filmId: uuid("film_id").notNull(),
	genre: text().notNull(),
	position: integer().notNull(),
}, (table) => [
	index("film_genres_genre_idx").using("btree", table.genre.asc().nullsLast().op("text_ops")),
	foreignKey({
			columns: [table.filmId],
			foreignColumns: [films.id],
			name: "film_genres_film_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.genre, table.filmId], name: "film_genres_pkey"}),
	unique("film_genres_position_key").on(table.position, table.filmId),
]);

export const helpfulVotes = pgTable("helpful_votes", {
	reviewId: uuid("review_id").notNull(),
	userId: uuid("user_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("helpful_votes_user_id_idx").using("btree", table.userId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.reviewId],
			foreignColumns: [reviews.id],
			name: "helpful_votes_review_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [profiles.id],
			name: "helpful_votes_user_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.userId, table.reviewId], name: "helpful_votes_pkey"}),
]);

export const follows = pgTable("follows", {
	followerId: uuid("follower_id").notNull(),
	followeeId: uuid("followee_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("follows_followee_id_idx").using("btree", table.followeeId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.followerId],
			foreignColumns: [profiles.id],
			name: "follows_follower_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.followeeId],
			foreignColumns: [profiles.id],
			name: "follows_followee_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.followerId, table.followeeId], name: "follows_pkey"}),
	check("follows_not_yourself", sql`follower_id <> followee_id`),
]);

export const blocks = pgTable("blocks", {
	blockerId: uuid("blocker_id").notNull(),
	blockedId: uuid("blocked_id").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("blocks_blocked_id_idx").using("btree", table.blockedId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.blockerId],
			foreignColumns: [profiles.id],
			name: "blocks_blocker_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.blockedId],
			foreignColumns: [profiles.id],
			name: "blocks_blocked_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.blockerId, table.blockedId], name: "blocks_pkey"}),
]);

export const peopleCredits = pgTable("people_credits", {
	filmId: uuid("film_id").notNull(),
	role: text().notNull(),
	position: integer().notNull(),
	name: text().notNull(),
	tmdbPersonId: integer("tmdb_person_id"),
}, (table) => [
	index("people_credits_tmdb_person_id_idx").using("btree", table.tmdbPersonId.asc().nullsLast().op("int4_ops")),
	foreignKey({
			columns: [table.filmId],
			foreignColumns: [films.id],
			name: "people_credits_film_id_fkey"
		}).onDelete("cascade"),
	primaryKey({ columns: [table.role, table.position, table.filmId], name: "people_credits_pkey"}),
	check("people_credits_role_known", sql`role = ANY (ARRAY['director'::text, 'cinematography'::text, 'editing'::text, 'music'::text, 'writing'::text, 'cast'::text])`),
]);

export const ratings = pgTable("ratings", {
	userId: uuid("user_id").notNull(),
	filmId: uuid("film_id").notNull(),
	value: numeric().notNull(),
	source: text().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("ratings_film_id_idx").using("btree", table.filmId.asc().nullsLast().op("uuid_ops")),
	foreignKey({
			columns: [table.userId],
			foreignColumns: [profiles.id],
			name: "ratings_user_id_fkey"
		}).onDelete("cascade"),
	foreignKey({
			columns: [table.filmId],
			foreignColumns: [films.id],
			name: "ratings_film_id_fkey"
		}),
	primaryKey({ columns: [table.userId, table.filmId], name: "ratings_pkey"}),
	check("ratings_value_half_steps", sql`((value >= 0.5) AND (value <= (5)::numeric)) AND (mod(value, 0.5) = (0)::numeric)`),
	check("ratings_source_known", sql`source = ANY (ARRAY['site'::text, 'import'::text])`),
]);

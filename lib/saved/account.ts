import type { Account, AccountValue, Sent } from "@/lib/account-store";
import { ask, NO_ANSWER, refusal, type Answer } from "@/lib/api/ask";
import { SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { SAVED_BATCH_MAX } from "@/lib/config";
import { hasSaved, isSameFilm, type SavedFilm } from "./model";
import { removedSavedAnswerSchema, saveFilmSchema, savedAnswerSchema, savedBatchAnswerSchema, savedFilmAnswerSchema, type NotSavedReason, type SavedBatch } from "./wire";

// The browser's side of the routes under /api/v1/me/saved: how the store in lib/saved/store.ts reads and writes a
// "Want to watch" that is kept in the person's account. Nothing here keeps anything, and nothing here touches
// what this browser stored before: that may be another person's.

const SAVED_ROUTE = "/api/v1/me/saved";

/** The account knows a film only by its TMDB id. A made-up film on a copy with no TMDB token has none. */
export const CANNOT_SAVE = "That film can’t be saved to your account.";

/** Why a batch left a film out, in words for the person. A film to take off that was not there is done, so it has no line. */
const BATCH_REASONS: Record<Exclude<NotSavedReason, "not-found">, string> = {
  full: "Want to watch is full. Remove a film first.",
  "film-not-found": "Some films weren’t found, so they weren’t saved.",
  "film-unavailable": "Some films didn’t load, so they weren’t saved. Try again.",
};

/** The films one list has that the other does not: `added` are in `after` only, `removed` are in `before` only. */
export function savedChanges(before: SavedFilm[], after: SavedFilm[]): { added: SavedFilm[]; removed: SavedFilm[] } {
  return {
    added: after.filter((film) => !hasSaved(before, film)),
    removed: before.filter((film) => !hasSaved(after, film)),
  };
}

/** One film as a request adds it. The moment is sent only when the server would take it. */
function toAdd(film: SavedFilm & { tmdbId: number }) {
  const moment = saveFilmSchema.safeParse({ savedAt: film.savedAt });
  return { tmdbId: film.tmdbId, ...(moment.success && { savedAt: film.savedAt }) };
}

const hasTmdbId = (film: SavedFilm): film is SavedFilm & { tmdbId: number } => film.tmdbId !== undefined;

/** A refusal, as the store is told of it. Signed out, or signed in as another person, is "someone else". */
function refused(answer: Answer): Sent<SavedFilm[]> {
  if (!answer.answered) return { ok: false, reason: NO_ANSWER };
  const reason = answer.ok ? null : refusal(answer.body);
  const someoneElse = answer.status === 401 || (answer.status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);
  return { ok: false, reason: reason ?? NO_ANSWER, ...(someoneElse && { someoneElse }) };
}

/** `list` with `saved` in it, each in place of the same film when it was there already. */
function withSaved(list: SavedFilm[], saved: SavedFilm[]): SavedFilm[] {
  return [...list.filter((film) => !saved.some((one) => isSameFilm(one, film))), ...saved];
}

/** The account's side of "Want to watch", through this site's own routes. */
export const savedAccount: Account<SavedFilm[]> = {
  async load(): Promise<AccountValue<SavedFilm[]>> {
    const answer = await ask("GET", SAVED_ROUTE);
    if (!answer.answered || !answer.ok) return "failed";
    const saved = savedAnswerSchema.safeParse(answer.body);
    if (!saved.success) return "failed";
    if (saved.data.keptIn === "browser") return { keptIn: "browser" };
    return { keptIn: "account", person: saved.data.person, value: saved.data.films };
  },

  /**
   * One film is one PUT or one DELETE. More than one, which is an import or its undo, goes through the batch
   * route, SAVED_BATCH_MAX at a time, the films to take off first. Every one of these is safe to send twice.
   *
   * The button shows one film as saved, or as taken off, before the account has answered. A person who opens
   * another page in that moment must not lose it, so that one request is finished after the page has gone.
   */
  async send(person, before, after): Promise<Sent<SavedFilm[]>> {
    const { added, removed } = savedChanges(before, after);
    // Nothing is sent when one film cannot be: the person is told, and the list on screen goes back to what is saved.
    if (!added.every(hasTmdbId)) return { ok: false, reason: CANNOT_SAVE };
    // A film with no TMDB id was never in the account, so there is nothing to take off.
    const toRemove = removed.filter(hasTmdbId);
    const left = before.filter((film) => !removed.includes(film));
    if (added.length + toRemove.length === 0) return { ok: true, value: left.length === before.length ? before : left };

    if (added.length + toRemove.length === 1) {
      if (toRemove.length === 1) {
        const answer = await ask("DELETE", `${SAVED_ROUTE}/${toRemove[0].tmdbId}`, { person, outlivesPage: true });
        // A film that was not there is gone, which is what was asked for.
        const gone = answer.answered && (answer.status === 404 || (answer.ok && removedSavedAnswerSchema.safeParse(answer.body).success));
        return gone ? { ok: true, value: left } : refused(answer);
      }
      const film = toAdd(added[0]);
      const answer = await ask("PUT", `${SAVED_ROUTE}/${film.tmdbId}`, { person, body: { ...(film.savedAt && { savedAt: film.savedAt }) }, outlivesPage: true });
      const saved = answer.answered && answer.ok ? savedFilmAnswerSchema.safeParse(answer.body) : null;
      return saved?.success ? { ok: true, value: withSaved(left, [saved.data.film]) } : refused(answer);
    }

    const changes = [...toRemove.map((film) => ({ remove: film.tmdbId })), ...added.map((film) => ({ add: toAdd(film) }))];
    const saved: SavedFilm[] = [];
    let problem: string | null = null;
    // One request at a time, so the server never has two writes to one person's list to put in order.
    for (let from = 0; from < changes.length; from += SAVED_BATCH_MAX) {
      const some = changes.slice(from, from + SAVED_BATCH_MAX);
      const body: SavedBatch = { add: some.flatMap((change) => ("add" in change ? [change.add] : [])), remove: some.flatMap((change) => ("remove" in change ? [change.remove] : [])) };
      const answer = await ask("POST", `${SAVED_ROUTE}/batch`, { person, body });
      const batch = answer.answered && answer.ok ? savedBatchAnswerSchema.safeParse(answer.body) : null;
      // The requests after this one are not sent. What was saved so far is read back by the store.
      if (!batch?.success) return refused(answer);
      saved.push(...batch.data.saved);
      for (const { reason } of batch.data.notSaved) {
        if (reason !== "not-found") problem ??= BATCH_REASONS[reason];
      }
    }
    return problem === null ? { ok: true, value: withSaved(left, saved) } : { ok: false, reason: problem };
  },
};

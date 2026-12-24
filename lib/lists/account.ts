import { z } from "zod";
import { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";
import { KEEPALIVE_BODY_MAX_BYTES, LIST_SAVE_TRIES, LOG_SAVE_RETRY_WAIT_MS, LOG_SAVE_WAIT_MAX_MS, LOG_SAVE_WAITS_MAX, LOGGED_AT_EARLIEST } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { DetailsToSend, FilmToSend, ListChanges } from "./changes";
import { filmsToSend } from "./changes";
import type { FilmList } from "./model";
import { listAnswerSchema, listFilmsAnswerSchema, listsAnswerSchema, type AccountList } from "./wire";

// The browser's side of the routes under /api/v1/me/lists: how the lists store (lib/lists/store.ts) reads and
// writes lists that are kept in the person's account. Nothing here keeps anything, and nothing here touches what
// this browser stored before: that may be another person's.

const LISTS_ROUTE = "/api/v1/me/lists";

/** The line for a change that got no answer. It may or may not be in the account, so it does not say which. */
export const NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

/** The line for a list the account cannot take as it is. The screens only make lists it can, so this is rare. */
export const LIST_NOT_SAVED = "That list wasn’t saved. Reload the page and make it again.";

/** The line for a film with no TMDB id. An account knows a film by that id and by nothing else. */
export function cannotKeepFilms(count: number): string {
  return count === 1 ? "That film can’t be saved to your account." : `${formatCount(count)} films can’t be saved to your account.`;
}

/** The line for films TMDB does not have, or has without what a film here needs. Sending them again cannot help. */
export function filmsNotFound(count: number): string {
  return count === 1 ? "That film wasn’t found, so it wasn’t added." : `${formatCount(count)} films weren’t found, so they weren’t added.`;
}

/** The line for films that did not load from TMDB in time. They may the next time. */
export function filmsDidNotLoad(count: number): string {
  return count === 1 ? "That film didn’t load. Try again." : `${formatCount(count)} films didn’t load. Try again.`;
}

/** What the server says about where the person's lists are kept. "failed" is when it could not say. */
export type AccountLists =
  /** `person` is who the server took the reader to be. Every write sends it back (see SIGNED_IN_AS_HEADER). */
  { keptIn: "account"; person: string; lists: FilmList[] } | { keptIn: "browser" } | "failed";

/** What came of sending changes. */
export type SentLists =
  /** Every change is in the account. `saved` holds each made or changed list as the database saved it, by its id in lower case. */
  | { ok: true; saved: Map<string, FilmList> }
  /**
   * A change was refused, or got no answer, and nothing after it was sent. `reason` is in words for the person.
   * `sentSome` is true when the account took something before that. `someoneElse` is true when the server said
   * the person these lists were read for is not signed in any more.
   */
  | { ok: false; reason: string; sentSome: boolean; someoneElse?: boolean };

/** The keeper for lists kept in the account. It is passed in, so the store's rules can be tested without a server. */
export type ListsKeeper = {
  /** Asks where the lists are kept and, when that is the account, reads all of them, newest made first. Never throws. */
  load: () => Promise<AccountLists>;
  /** Sends what was made, changed and removed, one request after another. Never throws. */
  send: (person: string, changes: ListChanges) => Promise<SentLists>;
};

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
type Answer = { answered: false } | { answered: true; ok: boolean; status: number; body: unknown; retryAfterMs: number | null };

/** How long a Retry-After header asks to wait, in milliseconds, when it says so in seconds. Null when it does not. */
function retryAfterMs(header: string | null): number | null {
  if (header === null || header.trim() === "") return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : null;
}

/**
 * Sends one request. Never throws: a lost connection, or an answer that is not JSON, is no answer.
 * The same as `ask` in lib/logs/account.ts. Account 3 (#232) moves that one to lib/api/ask.ts for every kind.
 */
async function ask(method: Method, route: string, sent: { person?: string; body?: unknown } = {}): Promise<Answer> {
  try {
    const text = sent.body === undefined ? undefined : JSON.stringify(sent.body);
    const response = await fetch(route, {
      method,
      headers: {
        ...(text !== undefined && { "Content-Type": "application/json" }),
        ...(sent.person !== undefined && { [SIGNED_IN_AS_HEADER]: sent.person }),
      },
      ...(text !== undefined && { body: text }),
      // A list is drawn as changed before the account has answered. A person who opens another page in that
      // moment must not lose the change, so the browser is told to finish sending it after the page has gone (#304).
      ...(outlivesThePage(method, text) && { keepalive: true }),
    });
    // A refusal to slow down or a timeout may come from in front of our routes, with a body that is not JSON.
    const body = response.status === 429 || response.status === 408 ? await response.json().catch(() => null) : await response.json();
    return { answered: true, ok: response.ok, status: response.status, body, retryAfterMs: retryAfterMs(response.headers.get("Retry-After")) };
  } catch {
    return { answered: false };
  }
}

/**
 * True for a write the browser can go on sending after the page that made it is gone. A browser refuses to start
 * one with a body over its limit, so a list long enough to be over it is sent the ordinary way.
 */
function outlivesThePage(method: Method, body: string | undefined): boolean {
  if (method === "GET") return false;
  return body === undefined || new TextEncoder().encode(body).length <= KEEPALIVE_BODY_MAX_BYTES;
}

/** The line a route refused with, or null when it gave none we can show. */
function refusal(body: unknown): string | null {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A list as the screens keep it. Whether others can read it is not shown or changed on any screen yet, so it is not carried. */
function toFilmList(list: AccountList): FilmList {
  const { id, name, description, ranked, createdAt, updatedAt, entries } = list;
  return { id, name, description, ranked, createdAt, updatedAt, entries };
}

/** Newest made first, as the browser has always shown them. Two made at the same moment keep one order, by id. */
function newestFirst(lists: FilmList[]): FilmList[] {
  return [...lists].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
}

/** Reads every page once. */
async function readEveryPage(): Promise<AccountLists> {
  const lists: FilmList[] = [];
  let person: string | null = null;
  let after: string | null = null;
  for (;;) {
    const answer = await ask("GET", after === null ? LISTS_ROUTE : `${LISTS_ROUTE}?after=${encodeURIComponent(after)}`);
    if (!answer.answered || !answer.ok) return "failed";
    const page = listsAnswerSchema.safeParse(answer.body);
    if (!page.success) return "failed";
    if (page.data.keptIn === "browser") return { keptIn: "browser" };
    // Someone else signed in between two pages, or the server gave the same page again.
    if ((person !== null && page.data.person !== person) || (after !== null && page.data.next === after)) return "failed";
    person = page.data.person;
    lists.push(...page.data.lists.map(toFilmList));
    after = page.data.next;
    if (after === null) return { keptIn: "account", person, lists: newestFirst(lists) };
  }
}

/** A moment the server takes for something made earlier (earlierMomentSchema in lib/lists/wire.ts). Any other is left out, and the server uses its own clock. */
const momentToSend = (moment: string) => (Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST) ? moment : undefined);

const isUuid = (id: string) => z.uuid().safeParse(id).success;

type Refused = { ok: false; reason: string; someoneElse?: boolean };
type Requested = { ok: true; status: number; body: unknown } | Refused;

/** The keeper that talks to this site's own routes. `wait` is passed in by tests, so they need not wait. */
export function listsKeeper(wait: (ms: number) => Promise<void> = pause): ListsKeeper {
  /**
   * Sends one change until an answer comes: at most LIST_SAVE_TRIES times. Every change here is safe to send
   * twice. A new list carries its own id, and the others say what a list should be, not what to add to it.
   * `fine` is a refusal that means the change is already made.
   */
  async function request(method: Method, route: string, person: string, body?: unknown, fine?: number): Promise<Requested> {
    /** How many times this change has waited because the server asked it to slow down. */
    let waits = 0;
    for (let tries = 1; ; tries++) {
      const answer = await ask(method, route, { person, body });
      let waitMs: number | null = null;
      if (answer.answered) {
        if (answer.ok || answer.status === fine) return { ok: true, status: answer.status, body: answer.body };
        const reason = refusal(answer.body);
        const notThem = answer.status === 401 || (answer.status === 409 && reason === SIGNED_IN_AS_SOMEONE_ELSE);
        // Asked to slow down (lib/limits). A person is watching, so only a short wait is sat through.
        const short = answer.status === 429 && answer.retryAfterMs !== null && answer.retryAfterMs <= LOG_SAVE_WAIT_MAX_MS;
        if (short && waits < LOG_SAVE_WAITS_MAX && tries < LIST_SAVE_TRIES) waitMs = answer.retryAfterMs;
        // A server that failed or timed out may take the same request the next time. Any other refusal stays true.
        const mayWorkYet = (answer.status >= 500 || answer.status === 408) && tries < LIST_SAVE_TRIES;
        if (reason !== null && !mayWorkYet && waitMs === null) return { ok: false, reason, ...(notThem && { someoneElse: true }) };
      }
      if (tries >= LIST_SAVE_TRIES) return { ok: false, reason: NO_ANSWER };
      if (waitMs !== null) waits++;
      await wait(waitMs ?? LOG_SAVE_RETRY_WAIT_MS);
    }
  }

  /**
   * Makes one list hold exactly these films. A film that did not load in time is sent again with the rest, and each
   * try finds more of them loaded. `notLoaded` and `notFound` count the films the list was saved without.
   */
  async function putFilms(person: string, id: string, films: FilmToSend[]): Promise<{ ok: true; list: FilmList; notLoaded: number; notFound: number } | Refused> {
    const body = { films: films.map((film) => ({ tmdbId: film.tmdbId, note: film.note, addedAt: momentToSend(film.addedAt) })) };
    for (let tries = 1; ; tries++) {
      const put = await request("PUT", `${LISTS_ROUTE}/${id}/films`, person, body);
      if (!put.ok) return put;
      const saved = listFilmsAnswerSchema.safeParse(put.body);
      if (!saved.success) return { ok: false, reason: NO_ANSWER };
      const notLoaded = saved.data.notSaved.filter((film) => film.reason === "film-unavailable").length;
      if (notLoaded > 0 && tries < LIST_SAVE_TRIES) continue;
      return { ok: true, list: toFilmList(saved.data.list), notLoaded, notFound: saved.data.notSaved.length - notLoaded };
    }
  }

  /** Sends a list's name, description or ranking, and gives the list as saved. */
  async function sendDetails(method: "POST" | "PATCH", route: string, person: string, body: DetailsToSend & { id?: string; createdAt?: string }): Promise<{ ok: true; list: FilmList } | Refused> {
    const sent = await request(method, route, person, body);
    if (!sent.ok) return sent;
    const saved = listAnswerSchema.safeParse(sent.body);
    return saved.success ? { ok: true, list: toFilmList(saved.data.list) } : { ok: false, reason: NO_ANSWER };
  }

  return {
    load: readEveryPage,

    async send(person, changes) {
      const saved = new Map<string, FilmList>();
      let sentSome = false;
      // Films a list was saved without. One film must not hold back the lists after it, so these are said at the end.
      let notLoaded = 0;
      let notFound = 0;
      const stop = (refused: Refused): SentLists => ({ ...refused, sentSome });
      const keep = (list: FilmList) => {
        saved.set(list.id.toLowerCase(), list);
        sentSome = true;
      };
      const keepFilms = (put: { list: FilmList; notLoaded: number; notFound: number }) => {
        keep(put.list);
        notLoaded += put.notLoaded;
        notFound += put.notFound;
      };

      // Deleted lists go first, so a person at LISTS_MAX who deletes one and makes one has room.
      for (const id of changes.removed) {
        // An id of another kind was never in the account, so there is nothing to delete.
        if (!isUuid(id)) continue;
        // A list that is not there is gone, which is what was asked for.
        const removed = await request("DELETE", `${LISTS_ROUTE}/${id}`, person, undefined, 404);
        if (!removed.ok) return stop(removed);
        sentSome = true;
      }

      for (const list of changes.made) {
        if (!isUuid(list.id)) return stop({ ok: false, reason: LIST_NOT_SAVED });
        const { id, name, description, ranked } = list;
        const made = await sendDetails("POST", LISTS_ROUTE, person, { id, name, description, ranked, createdAt: momentToSend(list.createdAt) });
        if (!made.ok) return stop(made);
        keep(made.list);
        const films = filmsToSend(list);
        if (films.length === 0) continue;
        const put = await putFilms(person, made.list.id, films);
        if (!put.ok) return stop(put);
        keepFilms(put);
      }

      for (const change of changes.changed) {
        if (change.details !== null) {
          const patched = await sendDetails("PATCH", `${LISTS_ROUTE}/${change.id}`, person, change.details);
          if (!patched.ok) return stop(patched);
          keep(patched.list);
        }
        if (change.films !== null) {
          const put = await putFilms(person, change.id, change.films);
          if (!put.ok) return stop(put);
          keepFilms(put);
        }
      }
      if (notLoaded + notFound === 0) return { ok: true, saved };
      const reasons = [...(notLoaded > 0 ? [filmsDidNotLoad(notLoaded)] : []), ...(notFound > 0 ? [filmsNotFound(notFound)] : [])];
      return { ok: false, reason: reasons.join(" "), sentSome };
    },
  };
}

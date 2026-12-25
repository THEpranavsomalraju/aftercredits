"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/button";
import { TextInput } from "@/components/field";
import { Poster } from "@/components/poster";
import { quietLink, sentenceLink } from "@/components/profile-parts";
import { quietButton, SeenSheet, starsPressed, wasPressed, WRITE_INVITATION } from "@/components/seen-sheet";
import { StarRatingInput, Stars } from "@/components/star-rating";
import { CARD_MIN_FILMS, SEARCH_MAX_CHARS, SEEN_RATE_PAUSE_MS, SEEN_RELATED_MAX_ROWS, SEEN_SEARCH_SHOWN } from "@/lib/config";
import type { ListedFilm } from "@/lib/films/types";
import { useFilmSearch } from "@/lib/films/use-film-search";
import { markToldCardPrinted, wasToldCardPrinted } from "@/lib/home/card-news";
import { relatedRowFor } from "@/lib/home/seen-actions";
import { withRating } from "@/lib/home/seen-rate";
import { layOutRows, seenKey, withRowAfter, type SeenRow } from "@/lib/home/seen-rows";
import type { SeenStage } from "@/lib/home/which";
import { filmKeyOf, newestFirst, type MyLog } from "@/lib/logs/mine";
import { logStore } from "@/lib/logs/store";
import { useMyLogs } from "@/lib/logs/use-my-logs";

type SeenScreenProps = {
  /** The rows as the server laid them out, without the films the person has logged. */
  rows: SeenRow[];
  stage: SeenStage;
  /** The "Me on film" button, when the person's card is printed, and whose card it is. */
  card?: { button: ReactNode; owner: string };
  /** True when this is the person's home page, and false at /seen, which stays once their home is their own page. */
  atHome: boolean;
  /** How many films they had logged and finished when the page was drawn. The page counts on from their log once it is read. */
  films: number;
  /** True when they follow someone, so the page links to what those people watched. */
  follows: boolean;
};

/** The film a window is open for, the row its poster is in, and whether it opens on the review box. */
type Opened = { film: ListedFilm; from: string | null; writing: boolean; opening: number };

/**
 * "Seen any of these?" (#336): the home page of a person with fewer than CARD_MIN_FILMS films. Rows of posters
 * to recognise, a search for what is not among them, and the import. Rating a film is the person's first log.
 *
 * - It says up front what the films are for: at CARD_MIN_FILMS their home page is made from them (#345). The
 *   count of what is left follows their log as each rating is saved, and at the last one the page gives way to
 *   that home page, once any window open on a film is closed.
 * - On a laptop the stars lie over a poster when the pointer or the keyboard is on it. Tab moves from one film's
 *   stars to the next, and the arrow keys rate.
 * - On a phone a poster opens a sheet with stars at full size (components/seen-sheet.tsx). A mouse opens it too.
 * - A rated film keeps its stars lit where it is, and is shown once more above the rows with one question,
 *   which opens the review box.
 * - A row that goes with the film joins under the row it was in (lib/home/seen-rows.ts).
 */
export function SeenScreen({ rows: firstRows, stage, card, atHome, films: filmsAtFirst, follows }: SeenScreenProps) {
  const { logs, ready, keptIn, saving: onItsWay } = useMyLogs();
  const router = useRouter();
  // The rows the page opened with stay: a film that is rated keeps its place, and nothing moves under the pointer.
  const [rows, setRows] = useState(firstRows);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  /** The film rated last on this visit. */
  const [last, setLast] = useState<{ film: ListedFilm; key: string } | null>(null);
  /** Ratings chosen and not yet in the log: the stars show them at once. */
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<Record<string, true>>({});
  const [problem, setProblem] = useState("");
  const waiting = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; save: () => void }>());
  const joined = useRef(0);
  /** How many films the server last said they have, when it was asked again on account of that answer. Null until it has been. */
  const askedAgainAt = useRef<number | null>(null);

  // The newest log of each film, by the film's key.
  const mine = useMemo(() => {
    const byFilm = new Map<string, MyLog>();
    for (const log of [...logs].sort(newestFirst).reverse()) byFilm.set(filmKeyOf(log.film), log);
    return byFilm;
  }, [logs]);

  // Where the browser keeps the log, the server could not take out the films already logged. The ones logged
  // before this visit go once the log has been read. A film rated here stays, with its stars lit.
  const loggedBefore = useLoggedBefore(ready, logs);
  const shownRows = useMemo(
    () => rows.map((row) => ({ ...row, films: row.films.filter((film) => !loggedBefore.has(seenKey(film))) })).filter((row) => row.films.length > 0),
    [rows, loggedBefore],
  );

  // A rating still waiting for the keys to be still is saved when the person leaves the page.
  useEffect(() => {
    const pending = waiting.current;
    return () => {
      for (const { timer, save } of pending.values()) {
        clearTimeout(timer);
        save();
      }
      pending.clear();
    };
  }, []);

  const ratingOf = (film: ListedFilm): number | null => chosen[seenKey(film)] ?? mine.get(seenKey(film))?.rating ?? null;

  async function save(film: ListedFilm, rating: number, from: string | null) {
    const key = seenKey(film);
    waiting.current.delete(key);
    setProblem("");
    setSaving((now) => ({ ...now, [key]: true }));
    const done = () => {
      setChosen((now) => without(now, key));
      setSaving((now) => without(now, key));
    };
    const notSaved = () => {
      done();
      setProblem(`${film.title} didn’t save. Try again.`);
    };

    try {
      await logStore.ready();
    } catch {
      return notSaved();
    }
    // The rating is a log, kept wherever the person's logs are kept (lib/logs/store.ts), which the server checks.
    const rated = withRating(logStore.read(), film, rating, { id: crypto.randomUUID(), at: new Date().toISOString() });
    if (rated.log === null) return notSaved();
    setLast({ film, key });
    if (rated.logs !== logStore.read()) {
      logStore.write(rated.logs);
      if (!(await logStore.kept())) return notSaved();
    }
    done();
    if (!rated.added) return;

    if (film.tmdbId === undefined || joined.current >= SEEN_RELATED_MAX_ROWS) return;
    joined.current++;
    const row = await relatedRowFor(film.tmdbId).catch(() => null);
    const [laidOut] = row ? layOutRows([row], new Set(logStore.read().map((log) => filmKeyOf(log.film)))) : [];
    if (laidOut) setRows((now) => withRowAfter(now, laidOut, from));
    else joined.current--;
  }

  // THE FILM THAT MAKES CARD_MIN_FILMS. The server is asked again once the account holds that many films and the
  // server's last answer (`filmsAtFirst`) was fewer. At home it then gives the person's own page (whichHome in
  // lib/home/which.ts), and at /seen it prints the card and the page keeps its rows.
  //
  // IT ASKS ONLY WHEN NOTHING IS STILL ON ITS WAY TO THE ACCOUNT (#356). The log on screen holds a rating from
  // the moment it is pressed, before the server has it. Two films rated one straight after the other used to
  // ask when the first was saved and the second was only on screen: the server counted one short, answered with
  // this page again, and was never asked a second time, so the person sat at "0 to go" until they reloaded.
  //
  // It asks once for each answer the server gives. An answer that is still short but has changed is asked about
  // again, and one that has not changed is left alone, so the page cannot ask in a circle. It waits for a window
  // that is open on a film, so nothing a person is writing is taken from under them.
  const inAccount = ready && keptIn === "account" && !onItsWay ? finishedFilms(logs) : 0;
  useEffect(() => {
    if (card || sheetOpen || inAccount < CARD_MIN_FILMS || filmsAtFirst >= CARD_MIN_FILMS || askedAgainAt.current === filmsAtFirst) return;
    askedAgainAt.current = filmsAtFirst;
    // The new page starts at its top, not at the row the last film was rated in.
    if (atHome) window.scrollTo(0, 0);
    router.refresh();
  }, [inAccount, filmsAtFirst, card, sheetOpen, atHome, router]);

  /** The stars of one film were set. A press is saved at once, and the arrow keys once they have been still. */
  function rate(film: ListedFilm, rating: number, from: string | null, how: "pressed" | "keys") {
    const key = seenKey(film);
    setChosen((now) => ({ ...now, [key]: rating }));
    const before = waiting.current.get(key);
    if (before) clearTimeout(before.timer);
    const saveNow = () => void save(film, rating, from);
    if (how === "pressed") {
      waiting.current.delete(key);
      return saveNow();
    }
    waiting.current.set(key, { timer: setTimeout(saveNow, SEEN_RATE_PAUSE_MS), save: saveNow });
  }

  /** The keyboard left a film's stars, or its window closed: a rating that was waiting is saved now. */
  function settle(film: ListedFilm) {
    const pending = waiting.current.get(seenKey(film));
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.save();
  }

  function open(film: ListedFilm, from: string | null, writing = false) {
    setOpened((before) => ({ film, from, writing, opening: (before?.opening ?? 0) + 1 }));
    setSheetOpen(true);
  }

  const lastLog = last ? mine.get(last.key) : undefined;
  const openedLog = opened ? (mine.get(seenKey(opened.film)) ?? null) : null;
  const statusOf = (film: ListedFilm, log: MyLog | null | undefined) => (saving[seenKey(film)] || chosen[seenKey(film)] !== undefined ? "Saving" : log ? "Saved" : "");

  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7 pb-16 sm:pt-10">
      <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-end">
        <div>
          <h1 className="text-[clamp(38px,6vw,60px)] leading-none font-bold tracking-[-0.035em] text-balance">Seen any of these?</h1>
          {stage === "starting" && (
            <p className="mt-4 max-w-[46ch] text-soft">
              Rate {CARD_MIN_FILMS} films or{" "}
              <Link href="/import" className={sentenceLink}>
                import your history
              </Link>
              , and Home is made from them.{" "}
              <span role="status" className="whitespace-nowrap text-ink tabular-nums">
                {Math.max(0, CARD_MIN_FILMS - (ready ? finishedFilms(logs) : filmsAtFirst))} to go
              </span>
            </p>
          )}
        </div>
        <div className="grid gap-2.5">
          <SeenSearch onPick={(film) => open(film, null)} />
          <p className="flex min-h-5 flex-wrap items-baseline gap-x-5 gap-y-1 text-sm text-soft">
            {stage !== "starting" && (
              <Link href="/import" className={quietLink}>
                Import your films
              </Link>
            )}
            {stage === "starting" && !card && <span>You on film is printed from your first {CARD_MIN_FILMS} films.</span>}
            {follows && (
              <Link href="/people" className={quietLink}>
                What people you follow watched
              </Link>
            )}
          </p>
        </div>
      </div>

      <p role="alert" className="mt-5 text-sm empty:hidden">
        {problem}
      </p>

      {card && <CardPrinted owner={card.owner}>{card.button}</CardPrinted>}

      {last && lastLog && (
        <section aria-label="Rated last" className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-line py-4">
          <div className="grid min-w-[240px] flex-1 grid-cols-[48px_minmax(0,1fr)] items-center gap-4">
            <Poster title={last.film.title} year={last.film.year} src={last.film.poster} color={last.film.accent} sizes="48px" decorative />
            <div>
              <p className="font-read text-[21px] leading-tight italic">{last.film.title}</p>
              <p className="text-sm text-soft">{[lastLog.film.director ?? last.film.director, last.film.year].filter(Boolean).join(", ")}</p>
              <p className="mt-1 flex items-center gap-2.5 text-sm text-soft">
                {lastLog.rating !== undefined && (
                  <span className="flex text-base">
                    <Stars rating={chosen[last.key] ?? lastLog.rating} />
                  </span>
                )}
                <span role="status">{statusOf(last.film, lastLog)}</span>
              </p>
            </div>
          </div>
          {lastLog.text === "" ? (
            <Button variant="quiet" onClick={() => open(last.film, null, true)}>
              {WRITE_INVITATION}
            </Button>
          ) : (
            <Link href={`/reviews/${lastLog.id}` as Route} className={buttonClass("quiet")}>
              Read review
            </Link>
          )}
        </section>
      )}

      {shownRows.map((row) => (
        <Row key={row.id} row={row}>
          {row.films.map((film) => (
            <Tile
              key={film.id}
              film={film}
              name={`${row.id}-${film.id}`}
              rating={ratingOf(film)}
              onOpen={() => open(film, row.id)}
              onRate={(rating, how) => rate(film, rating, row.id, how)}
              onLeave={() => settle(film)}
            />
          ))}
        </Row>
      ))}

      {opened && (
        <SeenSheet
          key={opened.opening}
          open={sheetOpen}
          film={opened.film}
          log={openedLog}
          rating={ratingOf(opened.film)}
          status={statusOf(opened.film, openedLog)}
          writing={opened.writing}
          onRate={(rating, how) => rate(opened.film, rating, opened.from, how)}
          onClose={() => {
            settle(opened.film);
            setSheetOpen(false);
          }}
        />
      )}
    </main>
  );
}

/** How many films a log holds that the person finished, each once: what the server counts toward CARD_MIN_FILMS. */
function finishedFilms(logs: MyLog[]): number {
  return new Set(logs.filter((log) => !log.didNotFinish).map((log) => filmKeyOf(log.film))).size;
}

function without<Value>(record: Record<string, Value>, key: string): Record<string, Value> {
  if (!(key in record)) return record;
  const rest = { ...record };
  delete rest[key];
  return rest;
}

const NONE: ReadonlySet<string> = new Set();

/** The keys of the films the person had logged when their log was first read on this visit. Empty until then. */
function useLoggedBefore(ready: boolean, logs: MyLog[]): ReadonlySet<string> {
  const [before, setBefore] = useState<ReadonlySet<string> | null>(null);
  if (ready && before === null) setBefore(new Set(logs.map((log) => filmKeyOf(log.film))));
  return before ?? NONE;
}

/** One row: its heading down the side on a wide screen and over the posters on a narrow one, and the wall of posters. */
function Row({ row, children }: { row: SeenRow; children: ReactNode }) {
  const [all, setAll] = useState(false);
  const id = `seen-${row.id}`;
  return (
    <section aria-labelledby={id} className="seen-row">
      <div className="seen-row-head">
        <h2 id={id} className="text-xl leading-[1.25] font-semibold tracking-[-0.01em] text-balance">
          {row.heading}
        </h2>
        {row.note && <p className="font-read text-[17px] leading-[1.3] text-soft">{row.note}</p>}
      </div>
      <div className="min-w-0">
        <ul className="seen-wall" data-all={all || undefined}>
          {children}
        </ul>
        <button type="button" aria-label={`Show more, ${row.heading}`} onClick={() => setAll(true)} className={`seen-more mt-2 ${quietButton}`}>
          Show more
        </button>
      </div>
    </section>
  );
}

type TileProps = {
  film: ListedFilm;
  /** The name of this poster's stars, different for every poster on the page. */
  name: string;
  rating: number | null;
  onOpen: () => void;
  onRate: (rating: number, how: "pressed" | "keys") => void;
  onLeave: () => void;
};

const tileSizes = "(min-width: 1024px) 130px, (min-width: 640px) 20vw, 33vw";

/**
 * One poster. Pressing it opens the film's window. Its stars lie over it when the pointer or the keyboard is on
 * it, and stay once the film is rated. Where nothing hovers, the stars only show the rating: a finger presses
 * the poster, and the window has stars a finger can press (.seen-tile in app/globals.css).
 */
function Tile({ film, name, rating, onOpen, onRate, onLeave }: TileProps) {
  return (
    <li className="seen-tile" data-rated={rating !== null || undefined}>
      {/* Out of the Tab order: the stars under it are the film's one stop, and a screen reader still finds both. */}
      <button type="button" tabIndex={-1} onClick={onOpen} aria-label={`Rate ${film.title} (${film.year})`} className="block w-full cursor-pointer rounded-poster">
        <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} sizes={tileSizes} decorative />
      </button>
      <div className="seen-tile-rate" onPointerDown={starsPressed} onBlur={onLeave}>
        <p aria-hidden="true" className="truncate text-[13px] leading-tight font-medium">
          {film.title}
        </p>
        <StarRatingInput
          name={name}
          size="poster"
          value={rating}
          label={`Your rating of ${film.title} (${film.year})`}
          onChange={(next) => onRate(next, wasPressed() ? "pressed" : "keys")}
        />
      </div>
    </li>
  );
}

/**
 * The line that the person's card is printed, with the "Me on film" button that opens it. It is said once: on
 * the visit the card is first there, in this browser, and never to a person who has already opened their card.
 */
function CardPrinted({ owner, children }: { owner: string; children: ReactNode }) {
  const told = useSyncExternalStore(
    noChange,
    () => wasToldCardPrinted(owner),
    () => true,
  );
  useEffect(() => {
    if (!told) markToldCardPrinted(owner);
  }, [told, owner]);
  if (told) return null;

  return (
    <section aria-label="You on film" className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 border-y border-line py-4">
      <p className="min-w-[200px] flex-1 text-lg leading-snug font-semibold">You on film is printed.</p>
      {children}
    </section>
  );
}

const noChange = () => () => {};

/**
 * The search beside the heading, for a film that is in no row. Picking a film opens its window. By keyboard:
 * type, the arrow keys move through what was found, Enter picks and Escape puts the list away.
 */
function SeenSearch({ onPick }: { onPick: (film: ListedFilm) => void }) {
  const { films, failed, loading, stale, typed, tryAgain } = useFilmSearch({ opensWithFilms: false });
  const listId = useId();
  const [text, setText] = useState("");
  const [listed, setListed] = useState(false);
  const [chosen, setChosen] = useState(0);
  const asking = text.trim() !== "";
  const found = asking && !failed ? (films ?? []).slice(0, SEEN_SEARCH_SHOWN) : [];
  const at = Math.min(chosen, found.length - 1);
  const shows = listed && asking;

  function pick(film: ListedFilm) {
    setText("");
    setListed(false);
    onPick(film);
  }

  return (
    <div className="relative" onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setListed(false)}>
      <TextInput
        type="search"
        role="combobox"
        aria-expanded={shows && found.length > 0}
        aria-controls={listId}
        aria-activedescendant={shows && found.length > 0 ? `${listId}-${at}` : undefined}
        aria-autocomplete="list"
        aria-label="Search for a film you’ve seen"
        placeholder="Search title or director"
        maxLength={SEARCH_MAX_CHARS}
        autoComplete="off"
        value={text}
        onFocus={() => setListed(true)}
        onChange={(event) => {
          setText(event.target.value);
          setChosen(0);
          setListed(true);
          if (event.target.value.trim() !== "") typed(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && shows) {
            event.preventDefault();
            return setListed(false);
          }
          if (stale || found.length === 0) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setChosen((at + (event.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
          }
          if (event.key === "Enter" && found[at]) {
            event.preventDefault();
            pick(found[at]);
          }
        }}
      />
      <div
        hidden={!shows}
        className={`absolute inset-x-0 top-full z-10 mt-1.5 rounded-dialog border border-line bg-bg p-1.5 transition-opacity duration-150 ease-out ${loading || stale ? "opacity-60" : ""}`}
      >
        <div aria-live="polite" className="px-2 text-sm text-soft">
          {failed ? (
            <p className="py-2">The search didn&rsquo;t load.</p>
          ) : films === null || (stale && found.length === 0) ? (
            <p className="sr-only">Loading films</p>
          ) : (
            found.length === 0 && <p className="py-2">No films match.</p>
          )}
        </div>
        {failed && (
          <button type="button" onClick={tryAgain} className={`px-2 ${quietButton}`}>
            Try again
          </button>
        )}
        <ul id={listId} role="listbox" aria-label="Films" aria-busy={loading || stale} hidden={found.length === 0}>
          {found.map((film, index) => (
            <li
              key={film.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === at}
              // The field keeps the keyboard, so pressing a film does not put the list away before the press lands.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => pick(film)}
              onPointerMove={() => index !== at && setChosen(index)}
              className="flex min-h-[52px] cursor-pointer items-center gap-3 rounded-button px-2 py-1.5 aria-selected:bg-raised"
            >
              <span className="w-[26px] shrink-0">
                <Poster title={film.title} src={film.poster} color={film.accent} sizes="26px" decorative />
              </span>
              <span>
                {film.title} <span className="text-sm text-soft">{[film.year, film.director].filter(Boolean).join(", ")}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

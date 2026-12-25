"use client";

import { useEffect, useRef, useState } from "react";
import { SEARCH_TYPING_PAUSE_MS } from "@/lib/config";
import type { FilmSearchAnswer, ListedFilm } from "./types";

/** What the last question was, so "Show more" and "Try again" can ask from there. */
type Asked = { q: string; page: number };

/**
 * The film search behind the log window and the film pickers. It asks /api/v1/films, the same search
 * the Films page uses.
 *
 * It opens with a first set of films before anything is typed, unless `opensWithFilms` is false: a search
 * that sits on a page, and not in a window somebody opened to search, then asks nothing until it is used.
 * Typing asks again after a short pause,
 * and a question still on its way is dropped, so an old answer never replaces a newer one. The films
 * already shown stay until the next ones arrive. From a keystroke until those arrive, `stale` is true:
 * the films on screen answer what was typed before, and the keyboard must not pick one of them.
 */
export function useFilmSearch({ opensWithFilms = true }: { opensWithFilms?: boolean } = {}) {
  // null means the first films have not arrived yet.
  const [films, setFilms] = useState<ListedFilm[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(opensWithFilms);
  // True from a keystroke until the films for it arrive, the pause before asking included.
  const [stale, setStale] = useState(false);
  const asked = useRef<Asked>({ q: "", page: 1 });
  const request = useRef<AbortController>(undefined);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /**
   * Asks for films, and drops the question before this one if it is still on its way.
   * Gives null when this question was dropped in turn. Throws when the search failed.
   */
  async function fetchFilms(next: Asked): Promise<FilmSearchAnswer | null> {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    asked.current = next;
    try {
      const address = `/api/v1/films?${new URLSearchParams({ q: next.q, page: String(next.page) })}`;
      const response = await fetch(address, { signal: mine.signal });
      if (!response.ok) throw new Error(`The film search answered ${response.status}`);
      const answer = (await response.json()) as FilmSearchAnswer;
      return mine.signal.aborted ? null : answer;
    } catch (error) {
      // A dropped question is not a failure: a newer one is already on its way.
      if (mine.signal.aborted) return null;
      throw error;
    }
  }

  function arrived(answer: FilmSearchAnswer | null) {
    if (!answer) return;
    setFilms(answer.films);
    setMore(answer.more);
    setFailed(false);
    setLoading(false);
    setStale(false);
  }

  function didNotArrive() {
    setFailed(true);
    setLoading(false);
    setStale(false);
  }

  function ask(next: Asked) {
    setLoading(true);
    fetchFilms(next).then(arrived, didNotArrive);
  }

  // The first films, before anything is typed. "loading" starts out true for them.
  useEffect(() => {
    if (opensWithFilms) fetchFilms({ q: "", page: 1 }).then(arrived, didNotArrive);
    return () => {
      clearTimeout(typingTimer.current);
      request.current?.abort();
    };
  }, [opensWithFilms]);

  return {
    films,
    more,
    failed,
    loading,
    stale,
    /** Call this with the field's text on every keystroke. */
    typed(q: string) {
      clearTimeout(typingTimer.current);
      // An answer still on its way is for other text, so it is dropped now and not when the pause ends.
      request.current?.abort();
      setStale(true);
      typingTimer.current = setTimeout(() => ask({ q: q.trim(), page: 1 }), SEARCH_TYPING_PAUSE_MS);
    },
    showMore() {
      ask({ ...asked.current, page: asked.current.page + 1 });
    },
    tryAgain() {
      ask(asked.current);
    },
  };
}

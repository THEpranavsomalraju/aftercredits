// For tests only. A made-up TMDB that answers for one film at a time, so no test ever reaches the real one.

/** TMDB's answer for a made-up film: the least a film here needs, plus a director, a genre and a poster. */
export function madeUpTmdbFilm(tmdbId: number, more: Record<string, unknown> = {}) {
  return {
    id: tmdbId,
    adult: false,
    title: `Made-up film ${tmdbId}`,
    release_date: "1979-05-25",
    runtime: 100,
    overview: "",
    genres: [{ name: "Drama" }],
    poster_path: `/poster-${tmdbId}.jpg`,
    backdrop_path: null,
    credits: { crew: [{ id: 7, job: "Director", name: "Ana Reyes" }], cast: [{ id: 8, name: "Jun Sato", order: 0 }] },
    external_ids: { wikidata_id: `Q${tmdbId}` },
    ...more,
  };
}

/** A TMDB "no" with this status. It asks for no wait, so a test of a TMDB that is down does not sit through the pauses. */
export const tmdbSays = (status: number) => new Response("{}", { status, headers: { "Retry-After": "0" } });

/** Waits, and stops with the signal's own error when the request is given up. */
function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = ms === Infinity ? undefined : setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)));
  });
}

/**
 * A made-up TMDB. Give its `fetch` to vi.stubGlobal. It has every film, unless a test changes `answer`.
 *
 *   tmdb.answer = (tmdbId) => (tmdbId === 404 ? tmdbSays(404) : Response.json(madeUpTmdbFilm(tmdbId)));
 */
export function testTmdb() {
  let open = 0;
  const tmdb = {
    /** The films it was asked for, in order. A film asked for twice is here twice. */
    asked: [] as number[],
    /** The most requests it ever had open at the same moment. */
    mostAtOnce: 0,
    /** How long each answer takes, in milliseconds. Infinity for a TMDB that never answers. */
    delayMs: (tmdbId: number): number => (void tmdbId, 0),
    answer: (tmdbId: number): Response => Response.json(madeUpTmdbFilm(tmdbId)),
    fetch: async (address: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const film = /^https:\/\/api\.themoviedb\.org\/3\/movie\/(\d+)\?/.exec(String(address));
      if (!film) throw new Error(`A test asked for ${String(address)}, which the made-up TMDB does not have.`);
      const tmdbId = Number(film[1]);
      tmdb.asked.push(tmdbId);
      tmdb.mostAtOnce = Math.max(tmdb.mostAtOnce, ++open);
      try {
        await wait(tmdb.delayMs(tmdbId), init?.signal);
        return tmdb.answer(tmdbId);
      } finally {
        open--;
      }
    },
  };
  return tmdb;
}

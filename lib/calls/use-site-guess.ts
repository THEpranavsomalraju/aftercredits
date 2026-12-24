"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { MyLog } from "@/lib/logs/mine";
import { gradingFor, gradingStore, ratedSignature, type GradingStore } from "./grading-store";
import { ratedFilms, siteGuess, type SiteGuess, type UsualRating } from "./guess";
import { workOutGrading } from "./keep";

/**
 * The site's guess for one film, from the person's logs.
 *
 * `guess` is undefined while it is being worked out: the logs are not read yet, or the server
 * has not answered. It is null when the server could not be asked, and `tryAgain` asks once more.
 *
 * The server is asked only when the person's rated films are not the ones the kept grading was
 * read from (lib/calls/grading-store.ts). Otherwise a film page asks nothing.
 *
 * `usual` is the film's own usual rating. `logs` are the person's logs or the stand-in ones, and null until they are read.
 */
export function useSiteGuess(usual: UsualRating | null, logs: MyLog[] | null, store: GradingStore = gradingStore) {
  const kept = useSyncExternalStore(store.subscribe, store.read, () => null);
  const rated = useMemo(() => (logs ? ratedFilms(logs) : null), [logs]);
  const signature = useMemo(() => (rated ? ratedSignature(rated) : null), [rated]);
  const grading = signature === null ? null : gradingFor(kept, signature);
  // The signature the server could not be asked about, and how many times the person asked again.
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    if (!rated || signature === null || gradingFor(store.read(), signature)) return;
    let stale = false;
    // What is kept is not read until it is known whose it is, so the server is not asked before then.
    void store
      .ready()
      .then(() => (stale || gradingFor(store.read(), signature) ? undefined : workOutGrading(rated)))
      .then((worked) => {
        if (stale || worked === undefined) return;
        if (worked) store.write({ signature, ...worked });
        else setFailed(signature);
      });
    return () => {
      stale = true;
    };
  }, [rated, signature, store, tries]);

  let guess: SiteGuess | null | undefined;
  if (signature === null) guess = undefined;
  else if (grading) guess = siteGuess({ usual, grading });
  else guess = failed === signature ? null : undefined;

  return {
    guess,
    tryAgain: () => {
      setFailed(null);
      setTries(tries + 1);
    },
  };
}

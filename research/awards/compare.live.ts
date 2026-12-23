import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { isPersonAward } from "@/lib/awards/catalogue";
import { mergeAwards, samePerson } from "@/lib/awards/merge";
import type { SourcedAward } from "@/lib/awards/types";
import { awardsFromAnswer, awardsQuery } from "@/lib/awards/wikidata";
import { accoladesListTitle, accoladesPart, articleUrl, awardsInHtml, firstRelease } from "@/lib/awards/wikipedia";
import { WIKIDATA_IDS_PER_REQUEST, WIKIDATA_USER_AGENT } from "@/lib/config";
import type { FilmAward } from "@/lib/films/types";
import { toTmdbFilm } from "@/lib/tmdb/client";
import { checkedPremiere } from "@/lib/tmdb/premiere";
import { wikipediaTitleOf } from "@/lib/wikidata/film";
import { toRecognition } from "@/lib/wikidata/recognition";
import truth from "./truth.json";

// Compares what the film page shows against truth.json, for the old way of reading awards and the new one.
// See README.md in this folder for how to run it and what the numbers mean.
//
// Every answer from the network is saved in the folder named by AWARDS_SAVED, so a second run asks for nothing.
// A first run makes about 130 requests, one every few seconds.

const saved = process.env.AWARDS_SAVED ?? "";
const PAUSE_MS = 2500;

/** The text at an address, from the saved copy when there is one. */
async function read(name: string, url: string, headers: Record<string, string> = {}): Promise<string> {
  const path = join(saved, name);
  if (existsSync(path)) return readFileSync(path, "utf8");

  const response = await fetch(url, { headers: { "User-Agent": WIKIDATA_USER_AGENT, ...headers } });
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  const text = await response.text();
  writeFileSync(path, text);
  await new Promise((done) => setTimeout(done, PAUSE_MS));
  return text;
}

type TruthAward = { name: string; won: boolean; year: number; people: string[] };

/** True when a shown award is the true one in everything but the year: the same award, result and people. */
function isSameAward(shown: FilmAward, truly: TruthAward): boolean {
  if (shown.name !== truly.name || shown.won !== truly.won) return false;
  if (!isPersonAward(truly.name)) return true;
  const people = shown.people ?? [];
  return (
    people.length === truly.people.length && truly.people.every((person) => people.some((one) => samePerson(one, person)))
  );
}

/** True when a shown award is the true one, year and all. */
function isRight(shown: FilmAward, truly: TruthAward): boolean {
  return isSameAward(shown, truly) && shown.year === truly.year;
}

it("compares the awards and premieres we show against the truth", async () => {
  expect(saved, "Set AWARDS_SAVED to a folder for the saved answers").not.toBe("");
  mkdirSync(saved, { recursive: true });
  const tmdbToken = process.env.TMDB_READ_TOKEN ?? "";
  expect(tmdbToken, "Set TMDB_READ_TOKEN, as in .env.local").not.toBe("");

  const ids = truth.films.map((film) => film.wikidataId);
  // What the page read before: every film's own Wikidata page, fifty films to a request.
  const entities: Record<string, { claims?: Record<string, unknown[]> }> = {};
  for (let start = 0; start < ids.length; start += WIKIDATA_IDS_PER_REQUEST) {
    const asked = ids.slice(start, start + WIKIDATA_IDS_PER_REQUEST).join("|");
    const answer = await read(
      `entities-${start}.json`,
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${asked}&props=claims|sitelinks&sitefilter=enwiki&format=json`,
    );
    Object.assign(entities, JSON.parse(answer).entities);
  }

  const lines: string[] = [];
  const count = () => ({ afterNoYear: 0, afterWrongYear: 0, awards: 0, beforeFound: 0, beforeRight: 0, afterRight: 0, afterWrong: 0, beforeWrong: 0, premieres: 0, premieresBefore: 0, premieresAfter: 0 });
  // The films the code was adjusted on, and the films it never saw until it was finished.
  const totals = { adjusted: count(), heldOut: count() };

  for (const film of truth.films) {
    const id = film.wikidataId;

    const total = film.heldOut ? totals.heldOut : totals.adjusted;

    // Before: the awards the page listed, read from the film's own Wikidata page. Past the first few it only counted them.
    const old = toRecognition({ claims: entities[id]?.claims ?? {} }).awards;
    const before: FilmAward[] = old?.shown ?? [];
    const beforeCounted = old ? old.moreWins + old.moreNominations : 0;

    // After: the query for the film and its people, and the film's Wikipedia pages.
    const answer = JSON.parse(
      await read(`${id}-query.json`, `https://query.wikidata.org/sparql?${new URLSearchParams({ query: awardsQuery(id) })}`, {
        Accept: "application/sparql-results+json",
      }),
    );
    const title = wikipediaTitleOf(entities[id]) ?? "";
    const article = title === "" ? "" : await read(`${id}-article.html`, articleUrl(title));
    const listTitle = accoladesListTitle(article);
    const tables = listTitle === undefined ? accoladesPart(article) : await read(`${id}-list.html`, articleUrl(listTitle));
    const fromWikidata = awardsFromAnswer(answer);
    const fromWikipedia = awardsInHtml(tables);
    const after: SourcedAward[] = mergeAwards(fromWikidata, fromWikipedia);

    const missed: string[] = [];
    let beforeFound = 0;
    let beforeRight = 0;
    let afterRight = 0;
    let afterNoYear = 0;
    let afterWrongYear = 0;
    for (const truly of film.awards as TruthAward[]) {
      // "Found" is the award and its result, whatever the year and with no name: all the old page ever showed.
      if (before.some((shown) => shown.name === truly.name && shown.won === truly.won)) beforeFound++;
      if (before.some((shown) => isRight(shown, truly))) beforeRight++;
      if (after.some((shown) => isRight(shown, truly))) afterRight++;
      else if (after.some((shown) => isSameAward(shown, truly) && shown.year === undefined)) {
        afterNoYear++;
        missed.push(`no year: ${truly.won ? "won" : "nominated"} ${truly.name} ${truly.year} (right, but we show it without its year)`);
      } else {
        if (after.some((shown) => isSameAward(shown, truly))) afterWrongYear++;
        const near = after.find((shown) => shown.name === truly.name);
        const said = near ? `we show ${near.won ? "won" : "nominated"} ${near.year} ${near.people.join("; ")}` : "we show nothing";
        missed.push(`${truly.won ? "won" : "nominated"} ${truly.name} ${truly.year} ${truly.people.join("; ")} (${said})`);
      }
    }

    // Wrong: an award we check that is shown and is not true. A festival prize's "nominated" is not checked.
    const isWrong = (shown: FilmAward) =>
      truth.checked.includes(shown.name) &&
      !(truth.winsOnly.includes(shown.name) && !shown.won) &&
      !(film.awards as TruthAward[]).some((truly) => truly.name === shown.name && truly.won === shown.won);
    const afterWrong = after.filter(isWrong);
    const beforeWrong = before.filter(isWrong);

    // The premiere, for the films whose premiere we are sure of.
    let premiereNote = "";
    if ("premiere" in film) {
      const tmdb = toTmdbFilm(
        JSON.parse(
          await read(
            `${id}-tmdb.json`,
            `https://api.themoviedb.org/3/movie/${film.tmdbId}?append_to_response=credits,external_ids,release_dates`,
            { Authorization: `Bearer ${tmdbToken}`, Accept: "application/json" },
          ),
        ),
      );
      const was = tmdb.details.premiere;
      const now = checkedPremiere(was, tmdb.details.earliestPremiere, firstRelease(article));
      const truly = film.premiere as { date: string; placeHas: string } | null;
      const right = (shown: typeof was) =>
        truly === null
          ? shown === undefined
          : shown !== undefined && shown.date === truly.date && shown.place.toLowerCase().includes(truly.placeHas);
      total.premieres++;
      if (right(was)) total.premieresBefore++;
      if (right(now)) total.premieresAfter++;
      const text = (shown: typeof was) => (shown ? `${shown.place} ${shown.date}` : "none");
      premiereNote = `premiere before: ${text(was)}${right(was) ? "" : " ✗"}, after: ${text(now)}${right(now) ? "" : " ✗"}`;
    }

    total.awards += film.awards.length;
    total.beforeFound += beforeFound;
    total.beforeRight += beforeRight;
    total.afterRight += afterRight;
    total.afterNoYear += afterNoYear;
    total.afterWrongYear += afterWrongYear;
    total.afterWrong += afterWrong.length;
    total.beforeWrong += beforeWrong.length;
    lines.push(
      `| ${film.heldOut ? "† " : ""}${film.title} (${film.year}) | ${film.awards.length} | ${beforeFound} | ${beforeRight} | ${afterRight} | ${afterWrong.length} | ${premiereNote.replace(/\|/g, "/")} |`,
    );
    for (const miss of missed) lines.push(miss.startsWith("no year") ? `    ${miss}` : `    missed: ${miss}`);
    for (const wrong of afterWrong) lines.push(`    wrong: ${wrong.won ? "won" : "nominated"} ${wrong.name} ${wrong.year} ${wrong.people.join("; ")} [${wrong.sources.join("+")}]`);
    for (const wrong of beforeWrong) lines.push(`    wrong before: ${wrong.won ? "won" : "nominated"} ${wrong.name} ${wrong.year ?? ""}`);
    if (beforeCounted > 0) lines.push(`    (before also counted ${beforeCounted} awards without listing them)`);
    lines.push(`    sources: wikidata ${fromWikidata.length}, wikipedia ${fromWikipedia.length} (${listTitle ?? "article"}), shown ${after.length}`);
  }

  const share = (part: number, of: number) => `${part}/${of} (${of === 0 ? "0" : ((100 * part) / of).toFixed(1)}%)`;
  const summary = (name: string, total: ReturnType<typeof count>) => [
    "",
    `${name}: ${total.awards} true awards checked`,
    `- Before, award and result listed (never a person; year not checked): ${share(total.beforeFound, total.awards)}, so missed ${share(total.awards - total.beforeFound, total.awards)}`,
    `- Before, fully right (the year, and the person for a person's award): ${share(total.beforeRight, total.awards)}, so missed ${share(total.awards - total.beforeRight, total.awards)}`,
    `- After, fully right: ${share(total.afterRight, total.awards)}, so missed ${share(total.awards - total.afterRight, total.awards)}`,
    `- After, of those missed: ${total.afterNoYear} are shown right but without a year, ${total.afterWrongYear} are shown with the wrong year, ${total.awards - total.afterRight - total.afterNoYear - total.afterWrongYear} are not shown or name the wrong people`,
    `- Shown but not true, among the awards checked: before ${total.beforeWrong}, after ${total.afterWrong}`,
    `- Premieres right, of the ones we are sure of: before ${share(total.premieresBefore, total.premieres)}, after ${share(total.premieresAfter, total.premieres)}`,
  ];
  const report = [
    "| Film († held out) | True awards checked | Before: award and result listed | Before: fully right | After: fully right | After: shown but not true | Premiere |",
    "|---|---|---|---|---|---|---|",
    ...lines,
    ...summary("The 40 films the code was adjusted on", totals.adjusted),
    ...summary("The 12 films held out", totals.heldOut),
  ].join("\n");
  writeFileSync(join(saved, "report.md"), report);
  console.log(report);
});

# Checking the awards against the truth

This folder measures how right the awards and premieres on a film page are. It is not part of the app, and it is not part of `npm run check`, because it talks to the network.

## What is here

- `make-truth.py` writes `truth.json`: 52 films from different decades and countries, each with the awards it really won or was nominated for among the ones we show, the year of each ceremony, who a person's award went to, and where and when the film premiered. 40 films were used while writing the code. 12 are marked `heldOut`: the code was not adjusted to them, so they say how it does on films it has not seen.
- `compare.live.ts` asks TMDB, Wikidata and Wikipedia about every film, and compares two things with the truth: what the page showed before (awards on the film's own Wikidata page only), and what it shows now (`lib/awards`).
- `report.md` is the result of the last run, in December 2026.

## How to run it

```
set -a && . ./.env.local && set +a
AWARDS_SAVED=/some/empty/folder npx vitest run --config research/awards/vitest.live.config.mts
```

It needs the TMDB token from `.env.local`. Every answer is saved in the `AWARDS_SAVED` folder, so a second run asks the network for nothing. A first run makes about 130 requests, one every few seconds, to stay well inside what Wikimedia allows. The report is written to `report.md` in that folder. Do not put the saved answers in the repository.

## What the numbers mean

- "Award and result listed" is the kindest way to count the old page: the award is there, as a win or a nomination. The year and the person are not checked, because the old page never named a person.
- "Fully right" is the strict way: the result, the year of the ceremony, and for a person's award the people.
- "Shown but not true" counts a wrong result among the awards we checked. For most films the truth lists nominations only for some givers (see `checked` and `winsOnly` in `truth.json`), so an award we show that the truth does not list is not counted as wrong.

## How sure the truth is

The truth was written from memory, then checked against Wikipedia's articles on the ceremonies for the cases where it and the sources disagreed. One mistake was found and fixed that way. It was not checked line by line against the awarding bodies' own records, because none of them allows a program to read its site. Treat a difference of one or two awards as within the truth's own error.

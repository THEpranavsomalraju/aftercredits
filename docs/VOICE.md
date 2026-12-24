# Voice

How the site's text is written. Every string a visitor can read follows this file: headings, buttons, labels, errors, accessible names, page titles, the saved picture and the download's readme.

Spare by default. A dry line now and then, in a few named places. Trust before charm.

## The ten rules

1. **Say less. The films are the voice.** If a line can be deleted and nobody loses anything, delete it.
2. **Never explain the interface.** No "Press a film to add it", no "Shown beside your username". If a control needs a sentence to be understood, the control is wrong. Say so in the pull request instead of writing the sentence.
3. **Never say what the screen already shows**, and never add a second sentence that reassures.
4. **Say a fact once.** Where things are stored, who can see them, and what is sent are each stated in one place a person will meet them, not on every screen.
5. **Plain on anything you press.** A button names what happens.
6. **Talk like a person.** Contractions (didn't, can't, you'll). No "we", "sorry", "please", "oops", no exclamation marks, no "so that…" explanations, no three-part lists for rhythm, no "not just X but Y".
7. **Film words only where they are the real name of the thing** (double bill, programme, print, rewatch). Swap in the ordinary word. If nothing is lost, it was costume.
8. **Dry, never perky, and rare.** A dry line is allowed in: a first-time empty state, the not-found page, a milestone, the taste story, the log window's placeholders, and the line about a call once the film is logged (the log window after saving, and the film page). At most one on a screen. It has to survive being read fifty times. If unsure, keep a straight face.
9. **Flat and exact** for errors, sign-in, privacy, import, export, deletion and anything about data. An error says what to do next.
10. **Big lines imply who this is for. They never say it.** No slogans about cinephiles or "people who care". Show it by what is promised and how it is said.

## Five tests for every string

1. Delete it and see who loses.
2. Does the screen already show this?
3. Say it aloud to a friend in the foyer.
4. Would it be fine the fiftieth time?
5. Is each film word the plain name of the thing?

## Decided words

| Use | Never |
|---|---|
| Want to watch | your list, saved for later, still to watch |
| this browser | this device |
| import (verb and noun) | bring over, upload |
| rewatch | watched more than once |
| Discussion | forums, threads |
| ratings, where it counts ratings | reviews, for the same count |
| Read review | Open review, Show review, Read full review |
| Create account | Create an account |
| Cancel | Not now, Keep it, Keep them |
| Delete (it is destroyed) / Remove (taken out of a collection) | Dismiss, used for either |
| Move earlier / Move later (a row), Move up / Move down (a column) | mixed |
| "{Thing} didn't {verb}. Try again." | "That did not work", "did not go through", and the like |
| British spelling: favourites, colour, programme, catalogue | catalog |

Words that are never used, because they sell: seamless, journey, unlock, dive, elevate, curate, passion, cinephile, film lover, community, home (as a place the site is for you; the Home page keeps its name), welcome to, let's, simply, just, easily.

## Punctuation

- Sentences end with a full stop.
- Headings, buttons, labels and status lines of three words or fewer do not.
- Sentence case everywhere.
- Apostrophes and quotation marks are the curved ones (’ “ ”) on screen. The download's readme is a plain text file and uses straight ones.

## Promises

Anything that says what is private, what is sent, where things are stored, what is free or who can see something must be true of the code as it is today. Read the code before changing such a line, and say in the pull request what the code does and where.

Where each fact is said:

| Fact | The one place |
|---|---|
| What leaves the browser when a file is chosen | Above the file button, on the history page and on the import screen |
| Where a person's log is kept | The import's result, and "Not built yet" on the promises page |
| What happens to a log a browser kept before accounts | The card on the Account screen and the import screen, and the promises page |
| Taste data is never sold, and the age to join | The join page, and the privacy and terms pages |
| What is kept about a person, who can see it and where it is sent | The privacy page |
| The rules for using the site | The terms page |
| Everything else that is promised | The promises page |

The download's readme repeats where the log is kept, because the file travels without the site.

## Required credits

These stay wherever the thing they credit is shown: TMDB, Wikipedia (CC BY-SA 4.0), Wikidata. The TMDB credit is in the footer of every page (`components/site-footer.tsx`).

## Accessible names

Accessible names and announcements stay complete and clear. Shorten one only when it repeats itself. Never remove one.

## Numbers

Every number in a sentence comes from `lib/config.ts`.

# Later

Ideas that are not in the plan yet. Add yours here so we do not lose it, and so the current sprint stays small.

Write one line per idea: what it is, and why it might matter. We read this list at sprint planning.

- iOS app in Swift on the same API
- 30-second video reviews attached to a written review, visible to friends only
- Paid tier with deeper stats and a yearly recap
- Sign in with Apple. Dropped from sprint 0 to keep sign-in to one provider. It needs a paid Apple Developer account, and so does the iOS app
- Sign in with Letterboxd, which would also let us import without a file. Only possible if Letterboxd approves our API application (#59)
- Store TMDB films in the database once #4 lands, replacing the development starter set. Until then real films only show on laptops and preview links that have a TMDB token
- Hide scores until you have watched the film, as an opt-in setting. Needs saved settings (#58)
- Free personal stats with crew breakdowns: most-watched cinematographers, countries, decades. Needs real logs (#21)
- Give Wikidata a contact address in `WIKIDATA_USER_AGENT`, such as a team mailbox or the site's address. Without one it allows about 10 requests a minute, with one about 200. Matters once films are stored in the database (#4) and fetched one by one
- Say which aspect ratio is which when a film has several (IMAX scenes, a flashback), from Wikidata's "applies to part" notes
- Each crew name on a film page links to that person's other films (TMDB person movie credits, filtered by job)
- Filter the Films page by country, language and runtime, once #89 adds that data
- Mood and pace votes on each film, shown as percentages. What readers most often praise in book trackers. Needs saved votes
- Community content notes on a film. Needs saved votes
- A yearly top-ten ballot with a comment per person, printed in full like a critics' poll
- Scores from other sites and canon-list ranks on the film page. The most-installed extension for other film sites adds this, but the data is not freely licensed
- Follow a director or cinematographer and hear when they have a new film
- Import screens (#29) wait on the import job (#28)
- Awards that Wikidata keeps on a person's page and not the film's (an actor's or cinematographer's award "for work" on the film). Reading them needs a request per person, which waits on the contact address above
- More awards on the film page than the short list in `lib/wikidata/recognition.ts`: acting prizes at Cannes, Venice and Berlin, the other BAFTA and César categories, critics' circles
- Bringing a newer export updates the ratings and reviews of films already kept. For now a film that is already kept is left as it is (#122)
- Keep the films an import could not match, so they can be fixed on a later visit. For now they are only on the import screen. Needs the database (#4)
- Look in our own films before asking TMDB when matching an import (#27), once films are stored in the database (#4)
- Show imported films on the profile, with their ratings. For now the profile only counts them (#122)
- Fill the Tags column of the downloaded `logs.csv` from how a film was watched and which cut ("70mm", "restoration"), so that detail survives an import elsewhere
- Check the downloaded `logs.csv` against Letterboxd's importer with a real import. Its help page could not be read while building #121, so the columns are from memory
- Put the day in the download's file name, so two downloads do not overwrite each other
- A choice to leave private logs out of the download, for a file meant to be handed to another site
- Build the download on the server (`GET /me/export`) once logs are saved (#21), so it holds Want to watch and lists from every device
- Check the IMDb ratings reader against a real file: the column names, the "Title Type" values and the text encoding are from other people's descriptions (#128)
- Read the day from an IMDb file's "Date Rated" as an optional watch date. Left out for now, because the day a rating was given is not always the day the film was watched
- Bring an IMDb watchlist into Want to watch. For now a list from IMDb is refused, because it cannot be told apart from any other list
- A plain CSV with a tmdbID or IMDb id column, such as our own `logs.csv`, could skip matching by title. For now it is matched by title and year
- More date spellings in a plain CSV (day/month/year and month/day/year cannot be told apart safely, so only year-month-day is read)
- Put kept imported films into "Download everything", so a restore can itself be downloaded again. For now the download holds logs, Want to watch and lists
- Keep every log of a film on restore, not only the newest, once logs are saved (#21)
- "Undo this import" on the profile takes back films only. Undo on the import screen also takes back what a restore put into Want to watch and lists

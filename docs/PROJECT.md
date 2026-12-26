# Halation: project brief and build plan

The name lives in one config value, `APP_NAME` in `lib/config.ts`.

This file describes the product. `design/demo.html` shows the look and motion. If they disagree, this file wins on behavior and the demo wins on visuals.

---

## 0. How to read this file

This is the original product brief. Use it for what the app is, how it should behave, and how it should look. It is a guide, and the team changes it as we learn.

What has changed since it was written:

- **The beta is about reviews first.** The first release is logging, rating, and reviews that give reasons. Taste matching and the Your taste score roll out after the beta has users. See `docs/SPRINTS.md`.
- **The Letterboxd import stays in the beta**, because imported ratings are the data that matching needs later.
- **The numbers in section 5 are not final.** The Everyone score needs `EVERYONE_MIN_RATINGS` ratings, which is 10, as the brief says. Matching thresholds get set from real beta data.
- **The taste story starts with four slides** built from a person's own films. The hottest take and closest match slides come with matching.
- **Tickets, owners, and dates** live in GitHub issues and `docs/SPRINTS.md`, and the old lists were removed from this file.

Rules that still hold:

- Do not add features that are not in this file. Put ideas in `docs/LATER.md`.
- Never commit secrets. Use `.env.local` and keep `.env.example` current.
- Do not scrape Letterboxd. All Letterboxd data comes from a file the user uploads.
- The demo's invented films, people, and scores are seed data only. Never ship them as real content.
- Items marked **Verify** came from memory. Check them against current docs before relying on them.

---

## 1. The product

A place to log, rate, and review films, for people who care about film and are tired of joke reviews and skewed ratings.

**Pitch:** Two scores for every film. What everyone thinks, and what you will probably think.

**Who it is for:** people who log most of what they watch and want better conversation about film.

**Platform:** a website, designed for phones first. A native iOS app comes later if people keep using the site. Android follows iOS.

**Access:** invite-only at launch.

### What makes it different

1. **Two scores.** "Everyone" and "Your taste" sit side by side on every film.
2. **Reviews of any length.** There is no minimum: three words are a review. No like counts, and a film's reviews come first from people the reader follows, then from taste closest to theirs. A rating counts toward the Everyone score with or without a review.
3. **Taste matching.** Users import their Letterboxd history, and the site finds people who rate like them.

---

## 2. Decisions already made

Do not reopen these without asking Pranav.

| Topic | Decision |
|---|---|
| Rating scale | 0.5 to 5 stars in half steps, so Letterboxd ratings carry over exactly |
| Review minimum | None. A review of any length is published, unless the log is private or the person keeps the review private (#191) |
| Rating speed | Logging a rating takes seconds. The review is optional and can come later |
| Scores while browsing | Always visible |
| Scores while rating | Hidden in the rating window, then revealed after saving |
| Social model | Follow people. No small matched group chats |
| Film discussion | Separate from reviews. Casual posts and jokes go there and never affect scores |
| Taste forums | Created by the app when a taste group is big enough. Users are invited, never added automatically |
| Votes on reviews | None. No like or helpful count is shown on a review, and nothing is ordered by popularity. A reader can say one of two named things about a review, and only its writer sees how many did |
| Front page | Led by films that people you follow love. Do not center it on films where scores differ |
| Return hooks | No streaks and no forced weekly events. People come back when they watch a film |
| Money | Later. A paid tier for extras. No third-party ads, ever. Logging, scores, and forums stay free |

### Rejected ideas

Approved or verified raters, weekly matches, small group chats, swiping through groups, and always-on live chatrooms.

### Open questions for Pranav

| Question | Default until he decides |
|---|---|
| Final name | Decided: Halation |
| Must new users send 1 or 2 invites to get in? | No. Show the taste card first, then offer 2 invites that can be skipped |
| Are imported Letterboxd reviews published? | The person chooses once, before anything is kept: "Publish my reviews" or "Keep my reviews private". Private is the default. The choice covers every review, whatever its length. Afterwards any one can be published or made private, and "Your log" can publish every private one at once |
| Do imported ratings feed the Your taste score? | Yes. They feed matching and Your taste. In the Everyone score a rating made on the site beats an imported one of the same film (#192) |

---

## 3. Scope

### Version one

A person can:

1. Join with an invite code
2. Upload a Letterboxd export
3. See, play, and share a taste card
4. See people with similar taste and follow them
5. Search for a film, log it, rate it, and write a review
6. See both scores on a film page
7. See a front page built from people they follow
8. Report content, block a person, and delete their account

### Version two

- Discussion tab on each film page
- Taste forums
- Notifications: a reply to you, or a person you follow reviewing a film you have seen
- AI check on reviews: does the review give a reason tied to the film? It never judges the opinion
- Export of diary data in Letterboxd's import format

The demo shows the Discussion tab. Build the tab layout in version one, but hide Discussion behind a feature flag.

### Later

- iOS app in Swift and SwiftUI, on the same API
- 30-second video reviews, visible to friends only, attached to a written review and never replacing one
- Android app in Kotlin
- Paid tier with deeper stats and a yearly recap

---

## 4. Screens

Match `design/demo.html` for layout and motion.

**Big screens.** The design is drawn for a laptop. On a screen wider than 1600px the page is laid out as if the screen were 1600px wide and then enlarged as a whole to fill it, up to 1.75 times. Both numbers are in `app/globals.css` under "Big screens", with what to mind when sizing things with `vw` or reading pointer positions in script.

### Join
- Fields: invite code, sign-in, Letterboxd export (`.zip`)
- Heading: "Bring your films with you"
- The user can skip the import and rate 10 films by hand
- After import: show the count, play the taste story, then offer "Find people"

### Forgot password (#340)
- **"Forgot password?" on the sign-in form** (`components/email-sign-in-form.tsx`, `components/forgot-password-form.tsx`) asks for the email, keeping what was typed, and "Send reset link" always answers "If that email has an account, a link to set a new password is on its way." (`askForResetLink` in `app/join/actions.ts`). The answer does not depend on the account: an email with one, an email without, and an account made with Google get the same line after the same work. Supabase is asked to send the email only once the answer is out (`after`), so the time it takes says nothing either, and a failure to send is logged without the email. Each ask is counted against the network address and against the email, under a hash of it (`password-reset-address` and `password-reset-email` in `RATE_LIMITS`)
- **The link in the email** comes back to `/auth/recover` (`app/auth/recover/route.ts`), which hands its one-time token to Supabase as a password reset and nothing else. A good token signs the person in and opens "Set a new password" at `/join/new-password`. A token that is too old, was opened before or is missing opens the same screen saying "That link has expired or was already used. Ask for a new one.", with the email form under it. The page the person was going to is carried through the email and back, and only ever a path on this site (`safeNextPath`)
- **"Set a new password" only works for a sign-in that began from that link** (`isRecovering` in `lib/auth/recovery.ts`). Supabase writes how a session began, and when, into the session it signs: a session that began from a link in an email no more than `RECOVERY_SESSION_MINUTES` ago may set a password without the old one, and no other may. Nothing the browser can write decides it. The sign-in gate (`proxy.ts`) sends a signed-out visitor to `/join` and a person who is simply signed in to Account, the page checks again, and the action (`setNewPassword` in `app/join/new-password/actions.ts`) checks a third time before it changes anything. So a browser left signed in cannot be used to skip the current password
- The new password follows the rules of sign-up, from one schema (`passwordSchema` in `lib/auth/credentials.ts`). Once it is saved every sign-in to the account is ended, the link's own included, and the person is signed in again with the new password and sent on by `afterSignInPath`. So one link sets one password, and a browser someone else was signed in on is signed out
- **An account made with Google alone has no password to set.** That is only said on the screen the emailed link opens, so only to someone who reads that account's email: "This account signs in with Google and has no password. You’re signed in.", with "Continue". Typing an email into the form never says it
- The made-up sign-in server of the account tests (`tests/account/fake-auth.mts`) keeps passwords, ends sessions and keeps the link an email would carry, so the whole path is tested in a browser with no email sent (`tests/account/forgot-password.spec.ts`)
- The settings each Supabase project needs for this are in `CONTRIBUTING.md`, "Supabase settings for sign-in emails". Until they are set and the project has an email sender, the form answers as always and no usable link arrives

### See your history first
- A public screen at `/try`, with no sign-in. A visitor chooses or drops the same files the import screen takes and sees the same film history
- The history opens with a short read of the person's taste (`components/taste-read.tsx`, worked out by plain functions in `lib/import/taste.ts`), in this order:
  1. Their highest rated films as a row of `TASTE_READ_POSTERS` posters, newest watch first among equal ratings. The `TASTE_READ_HIGHEST_LOOKED_UP` highest are looked up, more than the row holds, and films with a poster fill the row first, so a film TMDB does not have gives its place to the next one down. Only when there are too few posters does a film show as the plain tile with its title. A person who rated nothing sees the films they watched last
  2. "Where you split from everyone": the film they rated furthest above TMDB's public average and the one furthest below, each with their rating and the average. A film counts only with `TASTE_READ_MIN_VOTES` votes on TMDB and a gap of at least `TASTE_READ_MIN_GAP` stars, and a side with nothing is left out. The average is gray, like every figure made from other people's ratings, and a line says it is TMDB's
  3. "How you rate": one or two sentences from the file alone
  4. One sentence and the main button, "Sign in to keep these films". The sentence promises only what exists today: the films as a log, with ratings, dates and reviews
  5. The counts and the films by decade, smaller
- With fewer than `TASTE_READ_MIN_RATED` rated films there are only the posters, the button and the counts
- Once a file is read, the words about choosing one go, and the source and "Choose a different file" share one small line, so the posters and the start of the splits are on the first screen. What is sent is said again under the counts
- The file is read and every figure worked out in the browser. One thing is sent to the server: the titles and years of at most `TASTE_READ_LOOKUP_MAX` films, to find the posters and public averages (`lookUpReadFilms` in `lib/import/taste-actions.ts`). It needs no sign-in, so the size of the request, checked on the server, is its limit, with a rate limit for each network address (`taste-read` in `RATE_LIMITS`), counted under a hash of the address. The page says this before a file is chosen. Nothing else is sent for a signed-out visitor: no matching of the whole file and no search
- With TMDB down or no token, the poster row and the splits are left out and everything else shows. The page waits `TASTE_READ_WAIT_MS` at most
- All of it arrives in one moment: the posters one after another, then the lines. With reduced motion it is simply there
- The import screen shows the same read above "Finding your films"
- The main button leads to the join page and on to the import screen
- What was read is held in the browser's IndexedDB across sign-in, so the file is not chosen again. It is capped at `IMPORT_HELD_MAX_BYTES`, used once, and never used when older than `IMPORT_HELD_MAX_AGE_MS`. The import screen checks it again with Zod (`lib/import/held.ts`)
- A signed-in person who opens `/try` is sent to the import screen

### Welcome
- A screen at `/welcome`, with no header, where a new person chooses a username, a name, and an optional one-line "about". One main button, "Continue", and a quiet "Do this later"
- It is one screen. Keeping the profile and "Do this later" lead to the same place, decided by `afterWelcomePath` in `lib/auth/paths.ts`: the page the person was sent to sign in from when there was one (a film, say), and Home otherwise. One exception: a person holding a file from `/try` goes to the import screen, where the file is waiting. Importing is otherwise reached from the profile (see "Importing is first, or last" under Profile)
- Everyone ends up with a username. A person types one, or presses "Pick a random one", which puts a random username in the field, and again for another. A person who presses "Do this later" is given a random username by the server, with a name made from it ("Grainy Projector"). They can change both with "Edit profile"
- A random username is an adjective and a word from film-making or the cinema, such as `grainy_projector`. When that one is taken it gets a number, `grainy_projector_42`. The words are in `lib/profile/random-username.ts`, and a test checks every combination against the username rules
- The username is checked as it is typed, against the same schema the server uses (`lib/profile/username.ts`): lowercase letters, numbers and underscores, lengths from `lib/config.ts`, and a short list of reserved names. A refused one gets a plain reason under the field. Whether someone else has it is decided by the database's unique index when the form is sent, so two people can never get the same one
- A first sign-in ends here (`afterSignInPath` in `lib/auth/after-sign-in.ts`) and makes the person's row in `profiles`. A person who leaves without finishing is sent back here the next time they open any signed-in page, and then on to the page they were going to (`components/welcome-gate.tsx`). A returning person with a username never sees this screen
- Profiles are saved in the database, so they follow the person to every device. A profile the browser kept from before there was a database is left alone: it does not say whose it is, so it is never shown or offered
- When the database does not answer, the screens say so and nothing is shown as saved. The person can still use the rest of the site, and is not sent here until the database has answered
- Over the form is the person's **profile picture**: "Add picture", which is saved by itself and needs no username (see "Profile pictures" under Profile). It is optional, and a person who adds none keeps their initial
- A copy of the site with no `DATABASE_URL` keeps the profile in the browser instead, on the same kind of store as "Want to watch". There every sign-in passes through this screen, "Do this later" gives no username, and nobody is sent back

### Home
1. Poster carousel, "Loved by people you follow." Films rated 4 or higher by people the user follows, ranked by number of those people, then by which was loved most lately. The page color follows the centered film. With no follows, show "Loved this week."
2. "Friends just watched." One short row of at most `HOME_FRIENDS_SHOWN` posters, the newest watches of the people the reader follows (the first rows of "Lately" on People, read by `getFriendsWatches` in `lib/people/source.ts`), each with the friend, their rating and the day, and a link to People. With a database it is read from real follows and never shows a made-up person. A reader who follows nobody does not get this part. On the live site it is the only part of Home that is there, until the carousel and the reviews are read from real follows too (#33)
3. "Because you loved [film]"
4. "Being talked about" (version two)
5. Reviews from people the user follows, newest first, cut to four lines with a link to the full review. One person gets at most `HOME_REVIEWS_PER_PERSON` of them

### Home, for a signed-in person
Which page a person gets is decided in one place, `whichHome` in `lib/home/which.ts`. With a database no made-up person, review or score is ever on a signed-in person's Home. Only a laptop with no database still shows the demo's feed above.

- **Their own home** (#345; `components/personal-home.tsx`, `lib/home/personal.ts`, `lib/home/personal-source.ts`, `lib/home/reasons.ts`). A person with `CARD_MIN_FILMS` logged films or more gets it at `/`, whether they rated the films one by one or imported them. It is laid out as Films is: a carousel, then one layer under another
  - **The carousel is the same for everyone.** "Most watched this week" once `HOME_CAROUSEL_SIZE` films have each been logged by `HOME_MOST_WATCHED_MIN_PEOPLE` different people in the last `HOME_MOST_WATCHED_DAYS` days, counted by people and never by ratings, with logs kept private left out. Until then it is the list kept by hand, turned over each day, under "Seven for today" (the number is the list's length)
  - **The layers, in an order that never changes:** "Want to watch"; "More from [director]"; "Shot by [cinematographer]"; "A double bill you've half seen" (a bill from `DOUBLE_BILLS` with exactly one film logged); the years they watch most; "From [country]" (#356; the country their log leans to); "One left, [director]" (every feature but one logged); "Older than your log" (the canon kept by hand, from before their earliest film). Each has one line that says what in the log it is drawn from, written by `lib/home/reasons.ts` and true of the log
  - **Rules for every layer.** A logged film is never shown. A film is on the page once. A layer with fewer than `PERSONAL_LAYER_MIN_FILMS` films is left out. A director or cinematographer needs `PERSONAL_EVIDENCE_MIN_FILMS` films rated `PERSONAL_LIKED_MIN_RATING` or more, or one at `PERSONAL_ALONE_RATING`. Their rows hold only films of `PERSONAL_FEATURE_MIN_MINUTES` or more by at most `FEATURE_MAX_DIRECTORS` directors, so no commercial and no part of an anthology. The years need `PERSONAL_YEARS_MIN_SHARE` of the person's films, and show the best rated films of those years with `PERSONAL_YEARS_MIN_VOTES` votes or more, first in the languages of the person's own films of those years. A film's language is kept by its English name and asked of TMDB by code (`languageName` and `languageCode` in `lib/tmdb/client.ts`); the codes that are TMDB's own, such as `cn` for Cantonese, are named there by hand, and a film with no language (`xx`) has none (#355). Every star on the page is the page's accent colour, which follows the film in the middle of the carousel. What a layer shows turns over each day, as a function of the day and the log. No predicted score is shown. With no TMDB token, or when TMDB fails, the layers that need it are drawn from the database or left out
  - **The country** (#356). The countries that made a film are the ones the database already keeps for it, TMDB's production countries in TMDB's order. A film counts for one country, the first listed (`countryOf` in `lib/home/personal.ts`). The United States (`PERSONAL_COUNTRY_DEFAULT`) never gets the row, because most logs are mostly American films, and a film it had any hand in counts for it wherever it is listed: TMDB lists France first for "Mulholland Drive". The country with the most films gets the row once it has `PERSONAL_COUNTRY_MIN_FILMS` of them and `PERSONAL_COUNTRY_MIN_SHARE` of the person's films. The row is the best rated films from that country with `PERSONAL_COUNTRY_MIN_VOTES` votes or more, each looked up once so that a short, a film of parts, a concert film and a film the United States made too are left out. The name shown is the browser's own for the country (`lib/films/country.ts`), not one typed by hand. With no TMDB token the row is the films the database has that count for the country
  - **Animated films in the country and the years** (#356; `animatedAtMost` and `rowOfDay` in `lib/home/personal.ts`). TMDB's best rated films of Japan, and of many years, are mostly animated, whoever asks. Both rows hold animated films (TMDB's genre Animation, which `film_genres` keeps for a logged film and TMDB's lists give as a genre id) to the share of the person's own films from that country, or those years, that are animated: that share of `PERSONAL_ROW_SIZE`, rounded up. One animated film of their three gives at most three of seven, and none of theirs gives none, on every day. The rest of the row is the best rated films that are not animated. When that leaves less than a row, `PERSONAL_ROW_MORE_PAGES` more of TMDB's pages are read before the row is left short, or left out under its minimum. Neither row shows a film of a concert (TMDB's genres Music and Documentary at once), which TMDB's best rated lists of many years and countries start with
  - **No reason twice** (#356; `layOutLayers` in `lib/home/personal.ts`). A film of the log, or a person, that one layer's line names is not named by a layer under it, and no line is on the page twice. The layers are made from the top down: a director or cinematographer who could only be named for a film already named is not tried, one with another liked film is named for that one ("You gave Hero four stars, and one more four or above."), and a double bill whose seen half is named above gives way to another. When a layer has nothing else to name it is left out, and the layer above it keeps its line. The lines that count (the years, the country, older than the log) name nothing, so they never clash
  - **People they follow.** With `HOME_FOLLOWS_LAYERS_FROM` follow or more, "Watched by people you follow" and "What they wrote" sit directly under the carousel, by the same privacy rules as People. With none, one line at the foot says so. When there are reviews on the site, "Written lately" is the last layer: Reviews only, none of the person's own, one for each writer
  - One quiet link at the foot goes to "Seen any of these?" at `/seen`
- **"Seen any of these?"** (#336; `components/seen-screen.tsx`, `lib/home/seen-source.ts`). A signed-in person with fewer than `CARD_MIN_FILMS` films gets this page at `/`. Its first line says that Home is made from `CARD_MIN_FILMS` rated films or an import, and counts what is left as ratings are saved. At the last one the page becomes their own home. It asks the server for that once every rating it holds is in the account, never while one is still on its way: asked a moment early, the server counts one short, and the page would wait at "0 to go" (#356). An answer that is still short is asked again when the next rating lands. A person who follows someone and has too few films stays here, with a link to what the people they follow watched
- **Rows of posters to recognise, not what is on today.** "Widely seen" (TMDB's most voted films), "Since [year]" (the last `SEEN_RECENT_YEARS` years), "From the festivals" and "The usual canon" (TMDB ids kept by hand, `SEEN_FESTIVALS` and `SEEN_CANON`), and the decades in `SEEN_DECADES`. A span of years puts the best rated of its most seen films first. Each film is in one row only, a film the person has logged is left out, and a row with fewer than `SEEN_ROW_MIN_FILMS` films is not shown (`layOutRows` in `lib/home/seen-rows.ts`). No number is shown. With no TMDB token the rows kept by hand show the films the database has. Only a laptop with neither shows the demo's films, under "Made-up films"
- **Rating a film is the first log.** On a laptop the stars lie over a poster under the pointer or the keyboard. On a phone a poster opens a sheet with stars at full size. The rating is saved as a log with no date, through the same store and route as an import (`logStore.write`), so it is no news to anyone's "Lately". The film is then shown above the rows with its stars, "Saved" and one question, "What was it going for?", which opens the review box. What is written is saved on that log with `PATCH /api/v1/me/logs/:id`, so it is checked like any review. A row that goes with the film joins under the row it was in: "More by [director]", or "Also from [year]" when the director has too few films
- **The card.** One line says "You on film is printed from your first `CARD_MIN_FILMS` films." Once the person has that many, the page says once, in that browser, "You on film is printed." beside the "Me on film" button, and the rows go on. Nothing counts what is left
- Beside the heading are a film search for what is in no row and "Import your films"

### Home, for a visitor who is not signed in
- **The page at `/` for someone with no session** (#261; `app/visitor/home/page.tsx`, `lib/home/first-visit.ts`). The sign-in gate (`proxy.ts`) hands a signed-out `GET` of `/` to it, the way it hands over a person's public page, and the address stays `/`. Anything sent to `/` still goes to `/join`. A signed-in person's `/` is the Home above, which is a different page. It cannot be opened by name (`/visitor/home` is a 404), it reads nothing about who is asking, and search engines may list it
- **What is on it:** "You’re early", with the reader's problem (a film's reviews led by one-line jokes), what is done about it here (Reviews and Thoughts), that the site is in beta, and two ways on ("Create account" to `/join`, "See your film history first" to `/try`); the carousel, under no heading; "What’s different", five parts with a piece of the site beside each (double bills with the Films page's double bill of the day, Reviews and Thoughts as two tabs a visitor can press, the film page's own (`components/sorted-specimen.tsx`, #339): Reviews, open first, has an example review of one of the carousel's films that would pass the check, and Thoughts has a one-line joke with the reason it is there, both written for the page and nobody's, in one place so the page does not move, the Everyone score with one film's TMDB average worded as its film page words it, "You on film", and the Letterboxd import with the files it reads); a last part, "In progress", naming what is planned and not built (the Your taste score #214, people who rate like you #51, replies #215, a year's look back #288) beside a plain list under "Not built yet", with no dates; and one closing line with the link to the promises (#335)
- **Its films are TMDB's and nothing is made up.** The carousel is a list kept by hand, `FIRST_VISIT_FILMS` in `lib/config.ts`: TMDB ids, each with its title and year in a comment, for the lead to edit (#335). It claims nothing about what is in cinemas. Each day shows the next `HOME_CAROUSEL_SIZE` of them, going round the list, the same for everyone that day (`shelfOfDay` in `lib/films/layers.ts`), each asked of TMDB for its title, year, director and poster, with its poster's colour. A film TMDB cannot be asked about is left out, and under `FIRST_VISIT_MIN_FILMS` there is no carousel. No person, review or score of ours is on the page. A film's own page needs an account, so the poster in the middle leads to sign-in and back to that film. When TMDB cannot be asked the live site shows no carousel, no double bill and no score, and the words stand alone. Only a copy that is not live and has no TMDB token shows the demo's made-up films in the carousel, as films alone, under "Made-up films"
- **Every sentence on it is a promise** in the sense of `docs/VOICE.md`: the page's own comment names the code each one is true of. It says reviews are checked as a plain fact, which is true only where the check runs (`reviewCheckConfigured`): the owner decided the site does not launch without it (#261)

### Films
- Poster grid with both scores under each poster. Until scores are in the grid (#192) each poster has its title and year under it
- Every film on TMDB can be found, on the live site too. Search by title or director, as the person types. Sort by Your taste, Everyone, Most debated, Newest. Filter by genre, country, original language and runtime. TMDB answers every search, sort and filter (`findFilms` in `lib/films/search.ts`), so a search cannot be sorted or filtered: the other fields wait while there is one
- With nothing typed or chosen, the page is in layers (#265), and anything typed or chosen swaps them for the films that fit, at the same address. In order:
  - **In cinemas**: TMDB's "now playing" list for one country (`FILMS_IN_CINEMAS_REGION`), without films that are not out yet and films older than `FILMS_IN_CINEMAS_MAX_AGE_DAYS`. "Everything showing" opens all of it at `/films/showing`
  - **Director of the day**: one director and their features, oldest first. It says "every feature" only when each film was checked and none left out
  - **Double bill of the day**: two films and one plain line that says what links them
  - **Fifty years on**: the films of the year 25, 50, 75 or 100 years back, taking turns by the day
  - **A place and time**: one country and a run of years
  - **Every film**: the grid as before, opening on films that matter now: films in cinemas and films widely watched this week, in turn, then the most widely seen films
- The day's director, double bill and place are picked from the pools in `lib/films/programme-pools.ts` by `lib/films/programme.ts`: a plain function of the day in UTC, the same for everyone, with no random number, no database and nobody tending it. Nothing comes back until its pool has been through once. Check the pools against TMDB with `node scripts/check-programme.mjs` after changing them
- Every layer is TMDB's films, by TMDB id, so nothing made up can show in one. A layer TMDB fails for, or that comes back with fewer than `FILMS_ROW_SIZE` films, is left out that day and nothing fills it. With no TMDB token there are no layers
- On a phone a row is a strip the thumb moves, nothing moves by itself, and the sort and the filters fold behind a "Filters" button
- The log window, the film pickers (favourites, double bills) and the import's search ask the same function
- A film found this way goes by `tmdb-<id>`, and is saved in the database when somebody opens or logs it. Adult films are left out. When TMDB cannot be asked, the page says "Films didn't load." with "Try again". The made-up demo films show only on a laptop with no TMDB token, never on the live site

### Film page
- Backdrop, poster, title, year, director, "I watched this" button
- A "Want to watch" button beside it saves the film for later. A crew member's films have the same choice as a small button on each poster. Logging a film takes it off the list
- "Add to a list" beside those opens a small window: the person's own lists as rows to tick, and a field that starts a new list with this film in it. Each change is kept at once. A crew member's films have the same choice as a second small button on each poster
- Synopsis, genre, runtime, both scores with counts, and the score line
- Rating chart for each score
- The Everyone score is a button. It opens a panel (a window on a wide screen, a sheet from the bottom of a phone) titled "How people rated [film]". The panel has a chart set as a table, one row for each half star from 5 down to 0.5, each with a gray bar, the number of ratings and their share. Every count is exact, never shortened. The person's own rating has a mark in the accent color at the end of its bar and the words "You: 4" under the chart, and people they follow are small circles with their initials, named under the chart. When any of them rated the film, the same line gives their average and how many they are ("People you follow: 4.3 average from 3 people"), in gray like every figure made from other people's ratings. Below it are figures, each with a plain line on what it means: the number of ratings, the middle rating (set smaller than the rest), how split people are, the share who gave 4.5 or more, the share who gave 1 or less, how many did not finish, and how many watched it more than once. The last two are worded as facts about viewing, not as signs of quality
- Under the number of ratings, the panel says how the score is made: "One rating per person. The score starts at TMDB’s average, and each rating moves it." Where TMDB has too few votes it says "the average of every rating here" in place of TMDB's. It does not say that some ratings count for less. The promises page says that, once
- "How split" is one word, taken from the shape of the chart by `ratingShape` in `lib/scores/breakdown.ts`. Its numbers are in `lib/config.ts`, and its line says what was found in plain words
  - "Divided" means two camps: two peaks at least `EVERYONE_CAMPS_MIN_HALF_STARS_APART` half stars apart, the lowest bar between them at most `EVERYONE_CAMPS_MAX_DIP` of the smaller peak, and at least `EVERYONE_CAMP_MIN_SHARE` of all ratings on each side of that bar. The bars are evened out lightly first, so the pull of whole stars makes no false peaks. "Two camps: one around 4.5, one around 2, with fewer ratings between them."
  - "Agreed" means at least `EVERYONE_AGREED_MIN_SHARE` of ratings are within `EVERYONE_AGREED_WITHIN_HALF_STARS` half stars of the rating most people gave. "Most people landed close together: 76% of ratings are within half a star of 4."
  - "Mixed" is everything else, a flat spread included
  - A film with fewer than `EVERYONE_SHAPE_MIN_RATINGS` ratings gets no word, and the figure is left out
- A film under `EVERYONE_MIN_RATINGS` has no chart. From the database, nothing about its ratings is sent to the browser, so with so few a private rating cannot be read off a chart, and its "Not enough ratings yet" is plain text. With the demo's numbers that line opens the same panel, which says how many ratings the film has and how many it needs. With "Hide scores" on, the panel can only be opened after the person asks to see the score
- The panel's numbers come through `getScoreBreakdown` in `lib/scores/source.ts`. Where there is a database they are the film's real ratings, the ones in its score with each person once (`lib/scores/saved.ts`). Without one they are made-up demo numbers on laptops and preview links, and a score with no chart is not a button
- Under the buttons, the person's own rating of the film and their logs of it (newest first, at most `FILM_OWN_LOGS_SHOWN`), each with its date, a "Rewatch" mark and a link to what they wrote. These come from the person's log (`lib/logs/store.ts`), so a film that came from a file shows them just as one logged here does, and "Log this film" on it adds a rewatch. When a film has several rated logs, the newest one made here is the rating shown, and otherwise the newest from a file. The "You" mark in the Everyone score panel follows the same rule
- "Your taste", beside the Everyone score, is the site's guess of the rating this person will give, to one decimal like the Everyone score and in the film's color, with one line on what it is made from ("The Everyone score is 4.2. Across 6 films you rate higher than most people, which adds 0.3."). It is layers 1 and 2 of section 5, from `siteGuess` in `lib/calls/guess.ts`: the film's usual rating (the Everyone score, or TMDB's public average in stars where the film has none and at least `TMDB_AVERAGE_MIN_VOTES` people voted) plus how tough a grader the person is, read from their newest `GUESS_RATINGS_READ` rated films. That is worked out once and kept in the browser until their rated films change, so a film page asks the server nothing. Under `GUESS_MIN_RATINGS` rated films that have a usual rating it says how many more are needed, and a film with no usual rating has no guess. "Hide scores" covers it like any score
- Under the guess, once `RECORD_MIN_GUESSES` guesses have been answered by a rating, one gray line says how far off they have been ("Off by 0.4 stars on average over your last 60 films."). Under that count there is no line. "Call it" is a small text control that opens the star control for the rating the person expects to give. One call per film. Making it freezes the site's guess beside it for good, and the call can be changed or taken back until the film has a rating. Once the film is rated, the page shows the guess that was kept and one line ("You gave 3." or "Better than you expected. You said 3.5, gave 4.5. Halation was closer."). The first part says how the call landed, by how far the rating is from it and which way (`callLine` in `lib/calls/model.ts`, with `CALL_CLOSE_STARS` and `CALL_FAR_STARS`). A rated film with no guess on record shows no "Your taste" at all
- A film in the person's log that we have no page for opens at `/films/tmdb-<id>`. It comes from our database, which saves it the first time (see TMDB in section 6). Its Everyone score is worked out from its ratings in our database (section 5). Where there is no database it comes straight from TMDB, without Wikidata facts (`lib/films/tmdb-film.ts`)
- Reviews come in the order made for the reader: people they follow, then writers whose taste is closest to theirs, then everyone else, and last the writers they pressed "Not for me" on, each newest first. "Newest" switches to plain newest first, and it is the only other order. With no reader, or nobody followed and no match, and nobody marked, the order is newest first and the switch is not shown. Nothing is ever ordered by votes, thanks or how many people follow the writer. The user's own published review sits on top
- Reviews from the database are put in that order by the query, not by the page (#238; `publicReviewsOf` in `lib/reviews/saved.ts`, `GET /api/v1/films/:filmId/reviews`): followed writers first, then everyone else, each newest first, across every page and not only inside the one a browser has loaded. `?order=newest` is plain newest first. The order is each reader's own, worked out from their own follows on every request, and every answer is `private, no-store`. A review by a writer the reader follows has "Following" beside the name, and only that reader is ever sent it: nothing says who anyone else follows, and no count is shown. A block hides a review whoever follows whom. Closest taste is not part of this order yet: matches are not stored (#51), and nothing stands in for them. "Not for me" writers go last among the reviews the page has loaded. When the reader follows or unfollows someone between two pages, the next page goes on from where the last one ended in the order as it then stands, a review that would come twice is shown once, and one that was passed over is there when the film is opened again. The demo's made-up reviews, on a copy with no database, are ordered in the page (`orderForReader` in `lib/films/detail.ts`)
- No review shows a count of any kind. The only number beside a review is its writer's rating
- **Two tabs, Reviews and Thoughts (#44).** A model answers three questions about each public review when it is published or edited: does the text refer to the film, does it say what the writer thought or felt, does it point to something in the film. Each yes has to quote the review's own words (`lib/reviews/check`). Three yeses sit in Reviews. A text that was checked and did not get three sits in Thoughts. A text with no answers yet (never asked, the check could not read it, no key, edited since) sits in Reviews, so nothing is out of sight while it waits (`SITS_IN_THOUGHTS` in `lib/reviews/check/standing.ts`). Nothing is hidden or removed, and the two tabs between them hold every review a reader may read. A film with nothing in Thoughts has one section called Reviews and no second tab. Each tab says how many it holds. The tab is in the address (`?tab=thoughts`). A link that leads to a film's reviews ("Read reviews" in the log window once a log is saved, "All reviews of" and "All thoughts on" under a review) ends in `#reviews` (`reviewsAddress` in `lib/reviews/wire.ts`): the film's page opens at that section with the tab showing and the keyboard on it, also when the link is pressed on that film's own page, and the `#` is then taken out of the address (#349). Reviews keep their order. Thoughts are newest first. Neither has likes: likes on Thoughts are not built (`docs/LATER.md`). The review screen's previous and next stay within the review's own tab
- **What the writer sees, and nobody else** (`components/my-review-check.tsx`, on `/reviews/<their log id>`): "In Reviews" or "In Thoughts", and in Thoughts one sentence on why ("It doesn’t mention the film.", "It doesn’t say what you thought or felt.", "It doesn’t point to anything in the film.", or the last two in one) and one button, "This is a review". The three questions and the words the check quoted for them are not shown to the writer or sent to their browser (#309); only the admins' appeals screen has them. It asks a person to decide and moves nothing by itself, once for the same words. The appeal then reads "Asked. A person will read it.", "A person read it and kept it in Thoughts." or "A person read it and moved it to Reviews." Until the check has answered, nothing is shown at all
- **"I watched it."** When the check reads the text as saying the film was not watched or finished, the writer sees their quoted words, that their rating isn't in the Everyone score, and "I watched it", which wins at once (section 5)
- **Admins decide appeals at `/admin/appeals`**, which is not there for anyone else: the oldest open appeals with the text, the film, and what the check found, and "Move to Reviews" or "Keep in Thoughts". A text a person moved stays in Reviews whatever a later check of the same words says. Editing the words resets the check's answers, the ruling and "I watched it" at once: each is kept with a hash of the words it was about. `GET /api/v1/admin/review-appeals/cases` gives the rulings that overturned the check in the labelled set's shape, for `node scripts/review-check/run.mjs --set <file>`. That file holds real people's words and is never committed
- Beside each review, one small gray line: the day it was watched and how it was seen, where the log says (in a cinema or at home, the format, the cut, the version note, where, and "Rewatch"). It never says who with (`seenLine` in `lib/logs/log.ts`). The home page, the review screen and the review window show the same line
- Under someone else's review, one response: "Thank [first name]", which becomes "Thanked" with Undo. It replaced the two reasons of #186. No count is shown to any reader. The writer, and only the writer, sees who thanked them, on that review only, on the film page and on its own screen: "Thanks from marlowe, ojas_k and 4 others", the others opening into names (`THANKS_NAMES_SHOWN` in `lib/config.ts`), with "Only you see this." There is never a sum across reviews or on a profile. Nobody can thank their own review
- Until thanks are on the server (#202), `THANKS_REACH_WRITER` in `lib/config.ts` is false. The line beside Thank then says what is true today: "A thank stays in this browser for now. Once thanks are sent, [name] sees your name. "Not for me" is never sent." And a person's own review does not say who thanked them: only the made-up stand-in log does, with its made-up names (`showsThanksReceived` in `lib/responses/model.ts`). With the switch on the line is "If you thank [name], only [name] sees your name. Nobody sees "Not for me"."
- Beside it, "Not for me". It is the reader's own: it never reaches the writer or any count. That writer's reviews then go last for this reader on a film page, in the previous and next review of the review screen, and in the home page's reviews. Pressed, it says "You'll see fewer reviews from [name]." with Undo. A review has a thank, "Not for me", or neither
- Both sit behind one store (`lib/responses/store.ts`), kept in the browser under the key the two reasons used and checked with Zod in and out, so until the database holds them a thank reaches nobody. A reason kept from before is read as a thank. What a writer sees comes through `getThanksForMine` in `lib/responses/source.ts`: made-up demo names on laptops and preview links, and nothing on the live site. The film page, the review screen and the review window share the one control (`components/review-responses.tsx`). On a review marked as a spoiler it waits under the cover with the words
- The review screen (`/reviews/<id>`): the poster is the only picture, large and in view beside the words on a wide screen and small above them on a phone, with no film still behind the page. Under it the film's title, year and director, then "You logged it on …" and a link to the reader's own review, or "Log this film" and "Want to watch" for a reader who has not logged it. Beside the writer: Follow (kept in the page only until #31), and "You gave it" with the reader's stars when they rated the film. No match percent until matching exists. Under the words: the response, the previous and next review of the same film in the reader's order with their opening words (the left and right arrow keys go to them, except while typing or under an open window), "All reviews of [film]", and up to `MORE_FROM_WRITER_COUNT` more reviews from the writer. A review marked as a spoiler never sends its words as an opening line. With a database, the previous and next come from the first page of the film's real reviews and "More from" from the writer's other public reviews (`moreReviewsBy` in `lib/reviews/saved.ts`, behind the same public, username and block rules as every other read there); with none, from the demo's. A person's own review has no response and no previous or next: it has who thanked them, who can read it, and "More of yours". Replies are #215
- "More like this": up to `MORE_LIKE_THIS_COUNT` posters of the films TMDB recommends beside this one, or the films it calls similar when it recommends none (`getMoreLikeThis` in `lib/films/more-like-this.ts`). Films with no poster are left out, and so is the film itself. Each opens its film page, saved or not. When TMDB has none or cannot be asked, and for a made-up demo film, there is no row and no heading. Taste does not order it yet

### Log a film
1. Search and pick a film. What the search finds is a list: the arrow keys move through it and Enter picks
2. The window reads like the entry it makes: the film, the stars, one line for the details, and the review. Only the rating is asked for, so rating and Save is the whole of it. On a phone the window is a sheet that rises from the bottom of the screen. Enter in the details line saves, and so does Ctrl or Cmd with Enter anywhere in the window.
   The review's prompt: "What was the film going for? Did it get there? Name a scene that shows it."
   The details line asks "Where and how did you watch it?" and takes whatever is written: "on 35mm at the Prism with Maya, director's cut", "Netflix at home". Nothing in it is a fixed choice. A few phrases are offered under it while it is being written (in a cinema, at home, on 35mm, director's cut, "at …", "with …"), and pressing one writes it into the line. None comes from the person's earlier logs.
   The line is kept exactly as written (`logs.details_line`), and it is also sorted into the columns a log already had, by plain phrase matching with no model (`lib/logs/details.ts`): known phrases to how it was watched and which cut, "with …" to who with, "at …" to where, "rewatch" or "again" to the rewatch mark, and everything else to the version note as written, which is where a streaming service's name goes. When a word could mean something else it is left unsorted: "extended family visit" is not the extended cut, and "home alone" is not "at home". Left alone, the line shows what was understood part by part, and each part has a small menu to move it to another column or to say the guess was wrong. The server sorts the line when the log is saved, with those corrections, and what the window showed was a preview of that. A log from a file, and one made before the line, has no line: `detailsLineOf` builds one from its columns for when it is edited. "Your log" shows the sorted details under the film's credit. Who you saw it with, and the line itself, are never shown to anyone else, even on a public log.
   Three switches. "Did not finish", by the stars, makes the rating optional and keeps the log out of both scores. "Only you can see this", by Save, keeps the whole log private: the film, the date, the rating and the review. "Mark as spoiler" appears beside it once something is written. A review marked this way is published and counted like any other, but everywhere reviews appear its words stay covered behind "This review contains spoilers." and a "Show review" button until the reader asks.
3. Reveal: the user's rating next to both scores, with the dot sliding into place
   When the site had a guess for the film, the reveal adds one line: "Halation guessed 4.3. You gave 4." When the person had also called it, the line says what they gave, what the site said, what they said, and which was closer. A log with no rating leaves a call open
4. The log goes to the person's log through `add` in `lib/logs/store.ts`. Where logs are kept in the account, it is checked in the browser with the server's own rules, shown at once behind the window, and sent to `POST /api/v1/me/logs`. With no answer it is sent again with the same id, up to `LOG_SAVE_TRIES` times, so it is never saved twice. The window says "Saved to your log" only once the server has answered. When the server refuses or does not answer, the log is taken back out, the window stays on the form with everything as the person left it, and it says why. The unfinished log is cleared only after a save, so a reload loses nothing. On a copy with no database the server checks the log with Zod and hands it back (`checkLog`), and the browser keeps it. A rating saved to the account counts toward the film's Everyone score, and the window then shows the number the film's page shows (`everyoneAfterSaving`) and says the rating counts. A log the browser keeps reaches no score, and on the live site the window says so

### People
- **Two columns on a wide screen, one on a phone** (#297; `app/(app)/people/page.tsx`). Nobody is ranked by votes, thanks, followers or how much they wrote, and no such number is shown anywhere on the page
- **The side column** has a search box, "Name or @username", under it the link "Everyone on Halation" (see below), and then the people the reader follows, in alphabetical order by name and by nothing else. Pressing a name narrows the other column to that person (`/people?by=username`), and pressing it again, or "All", clears it. While narrowed, "Their page" opens the person's page. The list shows at most `PEOPLE_NAMES_SHOWN` names and then "Show all", which opens `/profile/following`. On a phone the names are one row that scrolls sideways
- **Search for people** (#290; `findPeople` in `lib/people/search.ts`, `GET /api/v1/people/search`). Results come as the person types, from `PEOPLE_SEARCH_MIN_CHARS` characters on: a username that starts with the text, or a name with a word that starts with it, whatever the capitals. Text that starts with `@` looks at usernames only. A username that matches exactly comes first, then names in alphabetical order, `PEOPLE_SEARCH_PAGE_SIZE` at a time and at most `PEOPLE_SEARCH_MAX_PAGES` pages. It finds only people the reader may read (`personCanBeReadBy`): never a person with no username, never across a block in either direction, and never the reader. Each result has the name, the @username, a Follow button and a link to their page, and nothing else: no count of films, followers or follows. The results are a panel over the page on a wide screen and sit in the page on a phone. The arrow keys move through them, Enter opens one, Escape clears the box, and with nobody found it says "Nobody called “…”."
- **Everyone on Halation** (#367; `everyoneFor` in `lib/people/everyone.ts`, `GET /api/v1/people/everyone`, `components/everyone-list.tsx`). For the beta, every person on the site can be found from People. Under the search box is a link, "Everyone on Halation", there whether or not the reader follows anyone. It opens `/people?show=everyone`: the same page with a list of everyone in place of "Lately", the newest account first and in no other order, `EVERYONE_PAGE_SIZE` at a time with "Show more", for at most `EVERYONE_MAX_PAGES` pages. Pressing the link again goes back. A reader who follows nobody also gets the newest `EVERYONE_ON_PEOPLE_SHOWN` of them on People itself, under "On Halation", with "Show all" when there are more. Who is listed is decided exactly as the search decides it, in the query (`personCanBeReadBy`): never a person with no username, never across a block in either direction, and never the reader. "Hide my profile from people without an account" keeps out visitors only, so such a person is listed for signed-in readers, as the search finds them. A row is the search's row: the name, the @username, a link to their page and a Follow button, which shows "Following" for someone already followed. Nothing else leaves the server: no email, no account id, no day anyone joined and no count. With nobody else on the site the list is one line, "Nobody else is here yet." A copy of the site with no database has no link and no list, and a signed-out visitor is sent to sign in, as before
- **"Lately"**, the other column (`latelyFor` in `lib/people/lately.ts`, `GET /api/v1/people/lately`): what the people the reader follows watched, newest watch day first, under a heading for each day, `LATELY_PAGE_SIZE` at a time with "Show more". A row has the poster, the film, who watched it, their rating, "Rewatch" or "Did not finish", and, when they wrote a public review, its first line and "Read review". A review with spoilers gives no line. It is read with the same fixed columns as a person's public log (`PUBLIC_LOG_COLUMNS`), so a log marked "Only you can see this", a private review, who a film was watched with, tags and the details line are left out by the query. A log with no watch day is not listed
- **"Because you loved [film]"**, under Lately (`throughFilmsFor` in `lib/people/through-film.ts`): people the reader does not follow who rated a film `THROUGH_FILM_THEIR_MIN_RATING` or more that the reader rated `THROUGH_FILM_YOUR_MIN_RATING`. It is worked out when the page is asked for and nothing is stored: the reader's newest `THROUGH_FILM_FILMS_TRIED` such films are tried, the newest `THROUGH_FILM_LOGS_READ` logs of each are read, and at most `THROUGH_FILM_GROUPS_SHOWN` films with `THROUGH_FILM_PEOPLE_SHOWN` people each are shown. A person is named under one film only. People the reader follows, people with no username and people across a block are never named, and private logs are never read. A film with nobody true to name is left out, and so is the whole part. It is not shown while the page is narrowed to one person
- **A reader who follows nobody** gets the search box, one line on what following does ("Follow someone and what they watch turns up here and on Home, and their reviews come first on a film. Nobody is told, and nothing is counted."), the "Because you loved" groups, then "Written this week": public reviews of films watched in the last `WRITTEN_THIS_WEEK_DAYS` days, newest first, one from a person and at most `WRITTEN_THIS_WEEK_SHOWN`, each with a Follow button
- **Follows are kept in the account.** Follow and "Following" are one press each way, through `PUT` and `DELETE /api/v1/people/:username/follow`. The button changes at once and goes back with the reason when the server refuses. The browser is told to finish sending a press after the page has gone (`keepalive` in `sendFollow`, `lib/people/account.ts`), so a follow pressed a moment before opening another page is still saved. A person followed from a result joins the names when the page is next read
- Who a person follows is theirs alone to read. Nothing on the site, and no route, says who follows a person or how many do
- On a copy with no database, the page shows the demo's made-up watches on laptops and preview links, with names that are not links and no search results, and nothing on the live site. A real signed-in person is never shown a made-up person

### Profile
- **Two columns on a wide screen, one on a phone** (#291; `app/(app)/profile/layout.tsx`). The side column has the person's mark (a circle with their initial), name, @username, about line and counts, then "Me on film", then "Edit profile" (which opens those fields in a window) and "Account" as quiet links, then "Favourites" as a block two posters across. It stays put while the other column scrolls, and in a window too short for it, it scrolls by itself. While the name is on its way the header shows gray lines as tall as the name, the counts and the row with "Me on film", so nothing under it moves when they arrive, and the favourites in the side column are drawn only once the name and counts are there (#304). Below `lg` there is no side column: the same header is compact, the mark beside the name and the two links beside the button, and the favourites are a row among the sections. On a copy of the site with no database, the profile and the home page each show one quiet line that leads to the welcome step until a username is chosen
- **Profile pictures** (#371). A person can give their profile a picture, on the welcome step and under "Picture" at the top of Account (`components/profile-picture.tsx`): "Add picture" opens the device's file chooser, the chosen file is framed in a square of `PROFILE_PICTURE_FRAME_PX` pixels with a circle marked in it, and it is moved by dragging or with the arrow keys and enlarged with "Zoom" (up to `PROFILE_PICTURE_ZOOM_MAX`). Nothing is sent until "Save". After that the buttons are "Change picture" and "Remove picture", which goes back to the initial at once and asks nothing. Someone who never adds one keeps the initial
  - **The browser only helps frame it.** It draws the framed square, at most `PROFILE_PICTURE_SENT_PX` pixels wide, and sends that, so the file the person chose never leaves their device. A chosen file must say it is a JPEG, PNG or WebP, be at most `PROFILE_PICTURE_CHOSEN_MAX_BYTES`, and open as a picture, or one line says to choose another
  - **The server trusts nothing it is sent** (`lib/profile/picture.ts`, `PUT /api/v1/me/profile/picture`). The form is checked with Zod: one file and nothing else. What kind of file it is comes from its first bytes, never its name or the type it came with, and only JPEG, PNG and WebP are opened. It may be at most `PROFILE_PICTURE_MAX_BYTES` and `PROFILE_PICTURE_MAX_SIDE_PX` pixels on a side. It is then drawn again as a new file with `sharp`: turned the way the camera held it, cut to a square about its middle (so a request made by hand that sends no square still gets one), made `PROFILE_PICTURE_PX` pixels wide and written as WebP. Only pixels cross over, so where and when a photo was taken and what camera took it are not in the kept picture
  - **One picture each, kept in the database** (`profile_pictures`, `lib/profile/picture-saved.ts`), about 10 KB. It is not in Supabase Storage: a public bucket would hand a picture to anyone with its address, and a picture has to follow the profile's rules. `profiles.avatar_url` is not used, and the picture on a person's Google account is never read or linked to
  - **Who is sent a picture follows the rest of the profile**, decided when the bytes are asked for (`GET /api/v1/people/:username/picture`) by the same two rules as every other read of a person (`lib/people/readable.ts`). A signed-in reader gets it unless a block stands between the two, in either direction. A visitor who is not signed in gets it unless the person turned on "Hide my profile from people without an account". A refusal is the 404 of a person with no picture, so nobody learns from it that they were blocked. Only the owner can set or remove theirs: whose picture a write is for comes from the sign-in, and no address names another person's
  - **Where it shows**: wherever a person's mark is drawn, by the one component (`components/avatar.tsx`). The top of a profile (the person's own, another person's, and the public page), the search for a person, the list of everyone, the names under "Following" and the Following screen, "Because you loved", a review on a film's page and the review's own screen, and the reader's own review on a film's page. The picture is drawn over the initial in a circle of the same size, so the initial shows until the picture arrives and stays when it does not, and nothing moves. A name is always beside a mark, so the picture has empty alt text and is not read out twice; where it stands alone (on Account and the welcome step) it is "Your picture". The made-up people of a copy with no database have none, and neither does the list of blocked people, who are not sent each other's
  - **Its address changes when the picture does** (`?v=`, the start of a hash of its bytes), so the reader's own browser may keep it for `PROFILE_PICTURE_CACHE_SECONDS` and still get a new one at once. Nothing between the server and the reader keeps it (`Cache-Control: private`)
  - **Reports and admins.** "Report" on a person's page covers their picture, as it covers the rest of the profile. An admin deletes a person's picture with `POST /api/v1/admin/people/:username/picture/remove`, which is written down like every admin write. The rest of the profile stays, and the person can add another. The Reports screen has no button for it yet, as it has none for removing a review
  - **Deleting an account deletes its picture**, through the profile row (`on delete cascade`). The download from Account does not hold the picture yet
- **"N following" opens `/profile/following`** (#297; `app/(app)/profile/following/page.tsx`): the people the reader follows, in alphabetical order by name, read from the reader's own list on the server (`listFollowing`, the function `GET /api/v1/me/following` answers with). Each row has the name, the @username, a link to their page and "Following", which unfollows in one press; pressing again follows them back, so a slip costs nothing. The address takes no username, so nobody can ask for another person's list, and it says "Only you can see this."
- **The other column is one screen at a time, each at its own address**, so Back and links work and the side column never moves: the sections (`/profile`), the whole log (`/profile/log`, and `/profile/log?year=2025` for one year), all of Want to watch (`/profile/want-to-watch`) and Account (`/profile/account`). Each of the last three has a "Profile" link back
- "Edit profile" also has three things the welcome step does not ask for, each optional. Pronouns: free text in the person's own words, at most `PROFILE_PRONOUNS_MAX_CHARS`, shown beside the @username. A link, meant for the person's writing: https only, no name or password in it, a named host and not a number address, checked by one schema that the server uses too (`lib/profile/link.ts`), and a refused one gets a plain reason under the field. It is shown as its bare address ("mara.example/writing"), as text, and opens in a new tab with `rel="noopener nofollow"`. And a switch, "Show my counts", on by default: off, the profile shows neither how many films are logged nor how many people are followed, and "Your log" gives no count of films or logs, in its heading or above "Show more"
- The sections, in the owner's order (#271, #291): the invitation to import (when it shows), "Recently watched", "Favourites" (here on a phone, in the side column on a wide screen), "Want to watch", "Lists", "Double bills", "On the record", then "Your log" as a row of years. Rows of posters move sideways on a phone and are one line on a wide screen. A phone shows fewer of each list until asked: `PROFILE_LISTS_SHOWN_PHONE` lists, `DOUBLE_BILLS_SHOWN_PHONE` double bill and `RECORD_CALLS_SHOWN_PHONE` calls, each with "Show all"
- **Account** (`/profile/account`) has the settings and the ways out, which used to end the profile: "Scores", "Privacy" with the switch that hides the profile from visitors (where the account keeps profiles), "Your data" with the download, "Import" (when it shows), "Blocked" (when the person has blocked someone), "Password" (for an account that signs in with an email and password), "Sign out" and, last of all, "Delete account", then a link to the promises page. "Password" has one button, "Change password", which opens a window that asks for the current password and the new one (`components/change-password.tsx`, `changePassword` in `app/(app)/profile/account/actions.ts`, #340). The server checks the current password by signing in with it on a Supabase client that keeps nothing, counts each try against the person and the network address (`password-change`), holds the new one to the rules of sign-up, and then ends every other sign-in to the account. An account made with Google alone sees no "Password" at all. "Delete account" is the very last control, under "Sign out": it is never beside a person's films and never beside the download
- **"Me on film"** opens the "You on film" card in a window that fills the screen, dark, with the card in the middle (`components/me-on-film.tsx`): focus stays inside, Escape and "Close" end it, and focus goes back to the button. The card is not on the page itself. Until the log is long enough for a card (`CARD_MIN_FILMS`) there is no button, and one quiet line stands in its place, with no heading and no link. The first time a person presses it a reveal plays and ends on the card: the contact sheet (`lib/reveal/sheet.ts`), on a phone and on a laptop alike (#319). The slit-scan (`lib/reveal/slit.ts`) is still in the code and nothing plays it: `REVEAL_ON_WIDE_SCREENS` in `lib/config.ts` says which of the two a laptop gets, and `lib/reveal/choose.ts` reads it. "Skip" and Escape end it at any moment, every later press opens the card at once, "Play again" on the card replays it, and with reduced motion there is none. That a person has seen it is kept in the browser under their id (`lib/reveal/seen.ts`). On the card no line glows at rest: halation shows only under the light, which follows the pointer or a finger, stronger the higher the film is rated and in the film's own poster colour (`lib/card/glow.ts`). The saved picture has no light, so in it the five-star lines glow and nothing else does (#287). "Play my taste" and the taste story are no longer on the profile (#291)
- **A card that cannot draw never takes the profile with it** (#285). In the window, "The card didn’t draw." stands in the card's place with "Try again", which draws it afresh, and nothing plays over a card that is not there (`components/you-on-film.tsx`, `components/card-did-not-draw.tsx`). The card is never drawn with colours that have not arrived: when the page's styles are late it looks for its colour tokens for a moment (`COLOURS_WAIT_MS`), then gives up with the same line. The button, its window and the reading of the card on the server sit inside one boundary on the profile (`CardOrLine`, Next's `catchError`), and so does another person's card: whatever of it fails, the same line stands where the button was and the rest of the profile shows. "Try again" there asks the server again
- A section with nothing in it stays only when something is started from it: "Favourites", "Lists", "Double bills" and "Your log" each keep one control, and at most one quiet line. "Recently watched", "Want to watch" and "On the record" are left out until they have something (`components/left-out-while-empty.tsx`), so a new person's profile is not a column of headings
- **Importing is first, or on the Account screen** (`importPlace` in `lib/import/place.ts`, drawn by `components/import-place.tsx`). A person with no films, or who has never imported, gets one line and one button at the top of the sections that leads to the import screen. Once an import is on record and they have films, nothing about importing is among the sections, and "Undo this import" and "Import more" are the "Import" section of the Account screen, above "Sign out". Whether a person has imported is the account's to say: the server looks for a row of theirs in `imports` (`lib/import/recorded.ts`), which the first saved log of an import makes and an undo leaves. The browser's own record of imports decides only on a copy of the site with no database, or when the database does not answer. One exception keeps an undo within reach: while this browser has an import that can still be undone, the "Import" section shows whatever else is true, because an import that added only to Want to watch leaves no row
- "Recently watched": the newest `PROFILE_RECENT_LOGS` logs as one row of posters, each with the title and year, the rating and the day. A log with no watch date is left out. It reads the same logs as the whole log and links to it ("Whole log")
- "Favourites": plain posters the person picks, two across in the side column (so the first four make a square) or a row on a phone, any number from one up to `FAVOURITES_MAX`, in the order they choose. No line, reason or rank is asked for, and it is never a fixed number of slots. "Add a film" opens the same film search double bills use, where each poster is a switch, so several can be added in one go. A film page has "Add to favourites" and "In your favourites" as a line of text under its buttons. "Arrange" puts a way to remove, "Move earlier" and "Move later" buttons and a drag handle on each poster, and "Done" takes them away again. While a poster is dragged the others move over to make room, once for each place it passes, and the new order is saved once, when it is let go (`lib/use-drag-order.ts`, with the sums in `lib/drag-order.ts`). With a database they are kept in the account (#229; `createMyFavourites` in `lib/favourites/store.ts`, `lib/favourites/account.ts`), so they follow the person to every device and other people see them on the profile. Every change sends the whole set in its order to `PUT /api/v1/me/favourites` and what was saved replaces what the screen showed (see "What the account keeps of a profile" below)
- Counts, shelf, taste card, "Your log" grouped by month, "Copy compare link"
- "Your log" on the profile is a grid of the years the person watched films in, three across on a phone and four on a wider screen, each with how many films, and each opens the log for that year. It shows the newest `PROFILE_LOG_YEARS_SHOWN` years, and "Earlier years" shows the rest. The counts are always there: "Show my counts" is about the line under the person's name. "Whole log" opens all of it
- The whole log (`/profile/log`, `components/your-log.tsx`) is every log the person has, whether made with "Log a film" or kept from a file. Nothing on the screen tells the two apart. Each row has the poster, title and credit, a "Rewatch" mark, tags, the rating (or "Not rated"), a link to what was written, and the day. Logs with no watch date sit together at the end under "No watch date". The log can be ordered by watch date or rating, narrowed to one release decade, and narrowed to the year it was watched in (the year is in the address), and a long one shows `LOG_PAGE_SIZE` at a time with "Show more"
- **A person can change or delete any log of their own (#364; `components/log-actions.tsx`).** Each of their logs has a "More" menu with "Edit log" and "Delete log": on "Your log", on the film's page beside each time they watched it, and on their own review screen. "Edit log" opens the log window filled with that log (`LogWindow` with `editing`), with one more field, "Watched on". Saving sends only what changed (`changeFor` in `lib/logs/edit.ts`) to `PATCH /api/v1/me/logs/:id`, so it is the same log after, and another viewing of the same film is not touched. "Delete log" asks first, in the small window: "Your log of [film] on [day] and your review of it will be gone." Neither shows anything until the account has answered: the window says "Saving" or "Deleting", stays open with "Your changes didn’t save. Try again." or "That log didn’t delete. Try again." when it did not, and the log is as it was. Both requests outlive the page. After the answer the page is read again, so the film's reviews, the "Me on film" card and Home are right
- **What changing a log does.** When the review's words or who can read it change, the review is checked again exactly like a new one, and until then it sits in Reviews: what the check said of the old words stands for nothing (the answers are kept by the words' hash). A change to the rating, date or details alone does not check again. Emptying the words removes the review and its check
- **What deleting a log takes with it.** The review, what the check found, its appeal and "I watched it" go with the log (the database removes them). A report of the review stays for the admins, with no review to show. Favourites, lists, Want to watch and double bills are about the film, so they stay. The log leaves "Lately" and followers' Home, its rating leaves the Everyone score (another viewing by the same person counts in its place), and the card and the layers of Home are worked out again from what is left. Under `CARD_MIN_FILMS` rated films the card steps back to how many more it needs and Home is "Seen any of these?" again. An import's record is not changed: undo skips a log that is gone and leaves one that was changed since, as before
- When private reviews are waiting, one line above the log says how many and offers "Publish them all", which asks once. Each review's own screen (`/reviews/<log id>`) has "Publish this review" and "Make this review private"
- The counts and "Download everything" all read the same logs
- **Every screen reads and writes the person's logs through one store: `lib/logs/store.ts`.** The server says where the logs are kept. `createMyLogs` asks `GET /api/v1/me/logs` once: with a database they are in the person's account, and on a copy with no database (or no sign-in keys) the browser keeps them in IndexedDB (10,000 logs with reviews do not fit in localStorage). Where the account keeps them, no screen draws the log a browser kept before, because it may be another person's (see the next point). A change shows at once and is sent after (`changesBetween` in `lib/logs/changes.ts`, in batches). When it is not saved, the account is read again and that is what shows. When the server cannot say what the person has logged, "Your log" says "Your log didn’t load." with "Try again", and never shows an empty log. Either way the logs are checked with Zod on the way in and out, and every tab is kept in step. On a laptop or a preview link with no logs of the person's own, the made-up demo log stands in (`lib/logs/source.ts`). The two are never mixed: the first log of the person's own replaces every stand-in
- **An import whose logs are kept in the account** goes through the same store (`keepImport` in `lib/import/use-import.ts`). The file is laid over the account's logs as the page read them, so a log that is here already is not sent, and the same file again sends nothing. The rest goes to `POST /api/v1/me/logs/batch`, `LOG_BATCH_MAX` logs at a time, one request after another, and the import screen says "Saving to your account." with how many of how many logs are saved. It says what the import did only once the last answer is in. A log whose film did not load in time is sent once more (`LOG_BATCH_FILM_TRIES`). When the account did not take every log, the screen says how many it has, keeps the rest in memory, and "Try again" sends only those. Logs that another try cannot save are counted by reason. When the server asks the browser to slow down (429 with `Retry-After`), the import waits and carries on by itself if the wait is no longer than `LOG_BATCH_WAIT_MAX_MS`, at most `LOG_BATCH_WAITS_MAX` times; past that it stops, keeps the logs for "Try again", and says when. A request that timed out (408) is kept for "Try again" too. Undo first reads the account, and does not start when it cannot ("Your log didn’t load, so nothing was undone. Try again."), or when another person is signed in. It removes the import's logs from the account first, and says "That import is undone." only once the server has answered. Until then Want to watch, the lists and the import's own record are not touched, so an undo that did not finish can be run again. The import's films for Want to watch go through the Want to watch store, so with a database they are saved to the account (`POST /api/v1/me/saved/batch`, `SAVED_BATCH_MAX` at a time) and the result waits for that answer too; when the account did not take them all it says "Some films for Want to watch didn’t save. Import the file again." Undo takes them off the same way, after the logs and before the lists and the record, and does not start when Want to watch could not be read. The films set aside are still kept in the browser, and the import's result says so. The lists an import makes go through the lists store, so with a database they are saved to the account, each only its owner's to read, and undo deletes them there
- **A log a browser kept from before accounts kept them is moved only when the person says so** (`lib/logs/left-here.ts`, `lib/logs/move.ts`, `lib/logs/mover.ts`, the card in `components/logs-left-here.tsx`). The profile and the import screen show one card where the account keeps the log, the browser holds logs, and this person has not answered. Before any answer only the count and the newest watch date are worked out and shown: no title, rating or word. "They’re not mine" reads, sends and deletes nothing, and is remembered for that person under `logs-left-here:<person id>`; another person on the browser is still asked. "Add them to my account" reads the logs and sends them itself (`lib/logs/move-send.ts`), `LOG_BATCH_MAX` at a time, with progress, because it needs the server's reason for each log and the log store does not keep it. A log keeps its id, the moment it was logged, its import and its privacy, so pressing twice adds nothing. An id the account cannot take (`kept-<tmdb id>` from an old import) gets one worked out from the person and the old id, the same every time, so a second try cannot add it twice and what this move saved is known by id, never by film and day. A log is already there only when the account's log says what it says, however it was found, and both are compared as the account keeps a log (the server's own schema trims the words, tidies the tags and drops a spoiler mark with no words). Under the same id the two must say exactly the same; a log changed in one place since, or the same old import kept by two browsers with different ratings, differs. Otherwise the account must hold a log of the same film, day and moment that says everything the browser's does and chose everything it chose (did not finish, rewatch, privacy, spoilers); one log of the account stands for one log of the browser. One that differs from the account's, or has no TMDB id, is not added and stays in the browser. A log counts as added only when it was not in the account when the card read it and comes back from the server saying what was sent. The card counts each log under one heading: added, already there, couldn’t be added this time, already in another account, differs, or can’t be added. An id the server says is not this person's was moved by someone else: the card says the logs are already in another account, shows nothing about that account, and never sends them under a new id. A short pause the server asks for is waited out, and a film that did not load holds up only its own log. When a request gets no answer, or the server asks for a long pause, the card stops. Either way it says once how many were added and how many were not, and "Try again" sends only the rest. Only when something is in the account does it ask "Delete the copy in this browser?". "Delete the copy" asks the account once more what it holds, compares every log again, and deletes exactly those the account holds; "Leave it" deletes nothing. The answer is remembered, and the card stays away, only when nothing left in the browser could still be added; while a log might be added on a later day (the account was full, a request was turned down) the card comes back on the next visit. When none can ever be added, "Don’t ask again" ends it. Want to watch, lists and the import trail are not touched
- **Other people's reviews come from the database where there is one** (`lib/reviews/saved.ts`). The film page and the review page read them on the server for the person who is signed in, through the same function the routes `GET /api/v1/films/:filmId/reviews` and `GET /api/v1/reviews/:id` answer with. Another person gets a review only when it is public (`REVIEW_IS_PUBLIC` in `lib/logs/saved.ts`), its writer has a username, and neither has blocked the other. A review they may not read is answered exactly like one that does not exist. Only a fixed list of columns is read, so who the writer watched with, their tags and their privacy choices never leave the server. Nothing is cached, so a review made private is gone from the next request. They come newest first, `REVIEWS_PAGE_SIZE` at a time, until follows (#31) and matches (#51) are saved. With a database, a film TMDB knows shows only these and never a made-up review. On a copy with no database, and for a made-up film, the pages show the demo's reviews
- "On the record": the site's guesses of this person's ratings, kept beside what they gave. Whenever a film gets its first rating on this site and the site had a guess for it, the guess is kept with the rating. The guess is worked out from the person's ratings as they were before that one (`bringRecordUpToDate` in `lib/calls/keep.ts`). Ratings that arrive in a file get no guess, because the site made none before them, but they do settle an open call. The section leads with the average miss over the newest `RECORD_LAST_FILMS` answered guesses, from `RECORD_MIN_GUESSES` of them on. Then "Surprises": up to `RECORD_SURPRISES_SHOWN` films whose rating was at least `RECORD_SURPRISE_MIN_STARS` from the guess, as posters with the two numbers, the films liked more than expected first. The person's own calls show under that only once they have made one: how often each was closer, and the newest `RECORD_CALLS_SHOWN` as rows, with "Show all" for the rest. The smaller distance from the rating given is closer, and equal distance is a tie. With a database it is kept in the account (#229; `createMyRecord` in `lib/calls/store.ts`, `lib/calls/account.ts`, the table `record_entries`), checked with Zod going in and out, and only the person can read it: the routes are under `/api/v1/me/record`, and no page of another person's asks for it. A call can be changed until the film is rated. After that the server keeps it as it stood: the site's guess and the day a call was made are never written twice, and a settled entry is never changed (`saveRecordBatch` in `lib/calls/database.ts`). The browser that sees the rating is the one that settles the call
- **What the account keeps of a profile** (#229; `lib/kept-for-person.ts`): favourites, double bills and the record. The server says where each is kept, as it does for logs: the first screen that needs one asks its `GET /api/v1/me/...` route once. A change shows at once, is sent, and what the server saved replaces it. A change the server refuses is taken back and the account is read again. A save sent as the page is left is sent with `keepalive` (`outlivesPage` in `lib/api/ask.ts`), so it is not lost. On a copy with no database the three stay in the browser, as below.
- **What a browser keeps for a person, it keeps under their id** (`lib/person-store.ts`, #284): how tough a grader they are, and on a copy with no database the record, favourites and double bills. A browser is shared, so only the value under the id of whoever is signed in now is read or written, and the next person to sign in starts with nothing. Who is signed in comes from the browser's own sign-in (`lib/logs/reader.ts`), and until it has said, nothing kept is read. What a browser kept under the plain key before this, or under another id, is never shown, copied or deleted: nobody can say whose it is. The same holds for favourites, double bills and calls a browser kept under a person's id before the account kept them: they are left where they are and nothing offers to move them (see `docs/LATER.md`). With nobody signed in, nothing is stored. A copy of the site with no sign-in keys has nobody to tell apart and keeps the plain key
- "Want to watch" on the profile is the `PROFILE_SAVED_SHOWN` films saved last as one row of posters, with a link to all of it
- All of Want to watch (`/profile/want-to-watch`): the saved films as posters, ordered by date saved, runtime or year ("Order by", then the orders in a box of their own, as on the log: `components/order-choice.tsx`), each with a way to remove it. Films not out yet sit apart under "Looking forward to" with their release dates, and move up on the day. "Pick one for tonight" asks how much time there is and suggests one film
- **Every screen reads and writes Want to watch through one store: `lib/saved/store.ts`.** The server says where it is kept, as for logs. `createMySaved` asks `GET /api/v1/me/saved` once: with a database the list is in the person's account, and on a copy with no database (or no sign-in keys) the browser keeps it in localStorage under `want-to-watch:v1`. The switch itself is `createAccountOrBrowserStore` in `lib/account-store.ts`, written once for every kind of thing a person keeps. Where the account keeps the list, the browser's own copy is never read, written or shown: it may be another person's, and moving it is #237. A save or a removal shows at once and is sent after (`lib/saved/account.ts`): one film is one `PUT` or `DELETE`, more than one goes through the batch route. When the server takes it, the row it saved replaces the one shown. When it refuses or does not answer, the account is read again, the film goes back to how it was, and the reason is said beside the control. When the list cannot be read, the profile says "Want to watch didn’t load." with "Try again" and never an empty list. A film with no TMDB id cannot be saved to an account. Logging a film takes it off the list through the same store, the download reads it, and other tabs read the account again when one of them saved
- "Double bills": beside their favourites, a person programmes up to `DOUBLE_BILLS_MAX` double bills, the way a repertory cinema does. The profile shows the first `DOUBLE_BILLS_SHOWN`, and "Show all" opens the rest. Each is laid out as the Films page lays out its double bill of the day, by the same component (`components/double-bill.tsx`, #289): the two posters side by side, the line in the person's words on what links them set large in the reading face (required, at most 140 characters, drawn as text, and a size smaller past `DOUBLE_BILL_LINE_LARGE_MAX_CHARS`), each title in italics with its director and year, and the combined running time. A film found by search comes with no director and no running time, so the profile asks for both once for each film on the bills on show, in one request (`GET /api/v1/films/details`, at most `FILM_DETAILS_BATCH_MAX` films, with the rate limits `film-details` and `films-fetch`), and remembers the answer (`lib/double-bills/details.ts`). On a copy with no database it is kept with the bill, so the next visit asks for nothing. Where the account keeps the bills, it is remembered until the page is loaded again (`billsAccount` in `lib/double-bills/account.ts`): the director and the running time are the film's, not the bill's, and the table does not hold them. Their lines hold their place while the answer is on its way, so nothing moves when it arrives. The running time is said only when both films have one. A request that fails shows what is known, and the film is asked for again on a later visit. The field asks "What links them?", and a few plain words such as "same director" are enough: it never asks for wit. It is how they say what they love and what they recommend in one move. "Programme a double bill" picks the first film, then the second, then asks for the line. "Pair this film" on a film page starts one with that film in place, and the film page then says "You paired this with" and names the other film. A bill can be edited, turned around, deleted ("Delete" on the bill asks once, and "Delete double bill" is in its window), and reordered with "Move earlier" and "Move later" or by dragging. A film cannot be paired with itself, and the same two films are kept once whichever plays first. With a database they are kept in the account (#229; `createMyDoubleBills` in `lib/double-bills/store.ts`, `lib/double-bills/account.ts`, the table `double_bills`). Every change sends the whole set in its order to `PUT /api/v1/me/double-bills`. No page shows them to anyone else yet
- "Lists": the person's own named lists, each a row with a small stack of its first posters, its name and how many films it holds. The profile shows the first `PROFILE_LISTS_SHOWN`, and "Show all" opens the rest. A list opens at its own address (`/lists/<id>`): its name, description and count, then its films as rows in the order the person chose, each with an optional short note. Films are reordered with "Move up" and "Move down" or by dragging, a list can be ranked (numbered) or not, and a quiet line says how many of its films are in the log ("7 of 12 watched"). A film's poster and its title each open the film's page
- One window makes a list and changes one (`components/list-window.tsx`): the name, an optional description, "Ranked", then the same film search the log window has. Pressing a film found ticks it and puts it in a row of small posters, and pressing it again, or its poster in the row, takes it out. The search keeps the keyboard: type, arrow to a film, Enter ticks or unticks it, and Ctrl or Cmd with Enter saves. Nothing is kept until "Create list" or "Save", which sends the list and all its films in one write, and a list needs a name first. A film the account did not take stays in the row, marked "Not added", with the reason by the button. "New list" on the profile, and "Add films" and "Edit list" on a list, all open it
- **With a database, lists are kept in the account** (`createMyLists` in `lib/lists/store.ts`, `lib/lists/account.ts`). The server says where they are kept, as it does for logs: the first screen that needs them asks `GET /api/v1/me/lists` and reads every page. A change shows at once and is sent after, one request after another: a new list is a `POST`, a deleted one a `DELETE`, a changed name, description or ranking a `PATCH`, and changed films, notes or order one `PUT …/films` for that list (`listChangesBetween` in `lib/lists/changes.ts`). The rows the server answers with replace the ones shown. A request with no answer is sent again, `LIST_SAVE_TRIES` times in all. Each write is sent so the browser finishes it when the person opens another page at once (`keepalive`, for a body up to `KEEPALIVE_BODY_MAX_BYTES`). When a change is refused or gets no answer, the account is read again, that is what shows, and the reason stands on the screen. When the account cannot be read, the screens say "Your lists didn’t load." with "Try again", and never "No lists yet". Every list is only its owner's to read, and no screen offers to change that yet. Where the account keeps the lists, `lists:v1` in the browser is never read or written: what a browser holds from before may be another person's, and moving it is #237. A film with no TMDB id cannot be put in an account's list
- On a laptop with no sign-in keys, and on a copy with no database, lists are kept in the browser, on the same kind of store as "Want to watch". There a list is private to the browser it was made in
- "Your data", on the Account screen: one quiet button, "Download everything", that builds a zip in the browser. Inside: `logs.csv` in the columns Letterboxd's importer reads, `reviews/` with one plain text file per log that has writing, `want-to-watch.csv`, `lists.csv`, `halation.json` with everything (including how watched, cut, did not finish, only you, spoilers, tags, rewatch, and whether a review is published), and a `README.txt`. Favourites, double bills and the record are in `halation.json` and in no other file. Private logs and private reviews are included, because the download is the owner's own. Logs come from `lib/logs/store.ts`

### Another person's profile
- **`/@username`** (#297; `app/(app)/people/[username]/page.tsx`). A signed-in person gets the whole page described here. A signed-out visitor gets its public parts only: see "A person's public page" below. A folder named `@…` means something else to Next.js, so the pages live at `/people/:username` and `next.config.ts` rewrites `/@:username` and every screen under it (`/log`, `/shared`, `/lists/<id>`) to them. Every link to a person is made by `personAddress` in `lib/people/shown.ts` and uses the `@` address. A signed-out visitor who opens anything under it but the page itself and a public list (`/log`, `/shared`) is sent to sign in and comes back to the same address. A person's own username sends them to `/profile`
- **One function decides who may be read**: `personFor` in `lib/people/profile.ts`, with the same rule as every other read of a person (`personCanBeReadBy`). A username nobody has, a person with no username and a block in either direction all give the same "That person isn’t here" page, word for word, and nothing says which it was
- **The same two columns as your own profile, without the owner's controls.** The side column has the mark, name, @username, pronouns, about line and link, then "Follow" or "Following" and a "More" menu that holds "Copy link", "Report" and "Block" (below), then "<Name> on film" when they have a card others may open, then their favourites two posters across. The count of films logged is there only when the person shows counts (`show_counts`): when they do not, the server never sends it, and the counts beside each year of their log are left out too. Nothing says who follows them, how many do, or whether they follow the reader
- **Block and Report** (#36, #272; `components/block-window.tsx`, `components/report-window.tsx`). Both are in the "More" menu on another person's profile, and in a menu of its own on someone else's review, on a film's page and on the review's screen ("Report review" and "Block <username>"). A person's own review has no menu, and neither have the demo's made-up reviews.
  - **Block asks first**, in a small window that says once what a block does: "You won’t see each other’s reviews or profiles while signed in, and neither of you will follow the other. <Name> isn’t told." It is saved through `PUT /api/v1/people/:username/block`. From a profile or a review's screen, which are then no longer there for the reader, they land on "Blocked" on their Account screen. From a review on a film's page, that writer's reviews leave the list at once and one line stands in their place, "You’ve blocked <username>." with "Undo". The other tab of the same film keeps what it had until the page is opened again.
  - **"Blocked" on the Account screen** (`components/blocked-people.tsx`, `getBlocked` in `lib/people/source.ts`): everyone the person has blocked, newest first, each with "Unblock", which is one press and asks nothing. The row stays until the page is opened again with "Block" in its place, so a slip costs nothing. The names are not links, because a blocked person has no page for whoever blocked them. The section is not drawn for a person who has blocked nobody, and it says "Only you can see this."
  - **Report** opens a small window with one choice of reason (`REPORT_REASONS` in `lib/config.ts`; "Spoilers with no warning" is offered for a review only) and a box for more, which may be left empty (`REPORT_DETAILS_MAX_CHARS`). It is saved through `POST /api/v1/reports`. The table keeps one text for the reason, so the choice's words and what was typed are kept together: "Spam: the same link under every film". The window then says "Report sent" and "<Name> isn’t told."
  - **Admins read open reports at `/admin/reports`**, which is not there for anyone else: the oldest first, each with what it is about, who made it, the day, the reason, and the review's words when anyone may read them. It only lists them. Removing a review and closing a report are still done through the admin routes
- **Follow is one press each way.** "Following" unfollows at once, with no question, and nobody is told. A refused follow puts the button back and says why
- **The other column, in order:** "You and <name>" (below), "Recently watched", "Reviews" (the newest `PERSON_REVIEWS_SHOWN`, then "Show more"), "Lists", each row opening that list's screen, then their log as a row of years with "Whole log", which opens `/@username/log`: every public log by month, a year at a time, `PERSON_LOGS_PAGE_SIZE` to a page. A section with nothing in it is left out, and a person with no public log has one line, "Nothing logged yet"
- **What a reader is never sent:** a log marked "Only you can see this", a private or removed review, who a film was watched with, tags, the details line (how it was watched, the cut, the place), and whether a private log was a rewatch. These are left out by the query, not hidden by the page (`PUBLIC_LOG_COLUMNS` and `PERSON_REVIEW_COLUMNS` in `lib/people/profile.ts`). A review with spoilers is covered until the reader asks for it, as everywhere else
- **"You and <name>"** is first in the other column, and is drawn only for the signed-in reader about themself (`sharedWith` in `lib/people/shared.ts`, `components/you-and-them.tsx`). The heading line says how many films both rated ("41 films you’ve both rated") and "All 41" opens `/@username/shared`: every such film in alphabetical order as rows with the two ratings as figures ("You 4½, Mara 2"), `SHARED_PAGE_SIZE` to a page with "Previous" and "Next". Under the heading, three parts, each left out when empty:
  - **Both loved:** films both rated `SHARED_LOVED_MIN_RATING` or more, the highest rated first, as one row of at most `SHARED_SHELF_FILMS` posters with both ratings under each
  - **<Name> loved, new to you:** films they rated that highly and the reader has not logged in any way, each with their rating and "Want to watch", the same list as every other Want to watch button, showing whether the film is on it
  - **You disagree on:** the `SHARED_DISAGREE_SHOWN` films whose two ratings are furthest apart, at least `SHARED_DISAGREE_MIN_STARS`, as rows with "Read review" when they wrote one the reader may read
  - With `SHARED_FEW_FILMS` films in common or fewer, they are all listed as rows instead of the two parts made from them, and there is no "All". With none in common the line says "Nothing you’ve both rated" and only "new to you" is drawn. When either person has rated nothing that counts, or there is nothing at all to show, the whole section is left out
  - **There is no percentage and no score of how alike two people are**, here or in the route. Only films
  - **What counts, for both people alike:** a rated, finished viewing whose log is not "only me", of a film TMDB knows. A person's rating of a film is the one the Everyone score would take, among those logs only. A private log is never read, the reader's own included, so each of the two is shown the same films from their side. The one exception only removes: a film the reader logged privately is not "new to you"
  - It is only ever worked out between the reader and the person in the address. The reader comes from the sign-in and nothing sent can name a second person. A block in either direction and a username nobody has give the same not-found. It is worked out on each request from the logs as they are, nothing is stored, and nothing is cached across readers. Each answer reads every rated log of both people, so it has a rate limit of its own (`people-shared`); a reader over it gets the profile without the section. On a phone each shelf is one row that moves sideways
- **Their card, for visitors** (`cardOf` in `lib/card/visitor.ts`, `components/person-on-film.tsx`). "<Name> on film" under "Follow" opens their card in the same full-screen window a person's own opens in, to read and turn over. It is printed on the server from the logs others are shown and from nothing else, so its count, its films and everything it says leave private logs out as if they had never been made. A visitor gets no reveal before it, no "Play again" and no "Save as a picture". The button is not there when what they log in public is fewer than `CARD_MIN_FILMS` films, and not for a person who turned "Show my counts" off, because the card counts their films. What a visitor's card can say: the most watched director, a cinematographer across directors, the share in black and white, the most watched decade, films seen again, countries, and the spread of ratings, all from the film's own facts and from the rating, the watch day and the rewatch mark their public log already shows. Nothing on it comes from who a film was watched with, tags or the details line: those columns are not read. Its "Printed" day is when their newest public log was made, never when a log was last changed. Its colours come the way the owner's do: each line is the colour kept on the film's own row, and a reader who opens the profile of a person with a card completes, after the page has gone out, the poster colours and Wikidata facts that the films of that person's public logs still lack (`fillVisitorCardFilms`, which runs `fillCardFilms` in `lib/card/fill.ts` with the same numbers, counted toward the reader's `card-fill` limit). That writes a film's colour to the film's row, as opening the film's page would, and never touches a film the person logged only in private. A person's own card and its reveal are as they were
- **One of their lists** has a screen at `/@username/lists/<id>` (`app/(app)/people/[username]/lists/[id]/page.tsx`, `listOfPerson` in `lib/lists/public.ts`), beside their side column: its name, what they wrote about it, how many films, and the films in their order, numbered when the list is ranked, each opening its page, with the note they wrote beside a film as text. A list that is "only me", an id no list has, a list that belongs to someone else and a block in either direction all give the same not-found page as a person who is not there. No screen yet lets a person make a list public: `PATCH /api/v1/me/lists/:id` takes `onlyMe: false`, and nothing on the site sends it
- **A person's public page, for a visitor who is not signed in** (#297; `app/visitor/people/[username]/page.tsx`, `lib/people/public.ts`). The same address, `/@username`, and the same two columns, with less in them:
  - **What it shows:** the name, @username, pronouns, about line and link; their favourites; "Recently watched", the newest `PROFILE_RECENT_LOGS` logs that have a watch day, each with its rating, and no "Whole log"; "Reviews", the newest `PERSON_REVIEWS_SHOWN` they published, a spoiler covered as everywhere else; and "Lists", the ones they made public, each opening at `/@username/lists/<id>`. A section with nothing in it is left out, and a person with nothing public has one line, "Nothing here yet"
  - **What it never shows, because none of it is read:** how many films they logged, their log by year or the whole of it, "You and them", their card, the "More" menu, anything said back to a review, and anything from a log marked "Only you can see this" or a private review. Double bills are not there either: they are still kept in their owner's browser
  - **Nothing on it leads to a page that needs an account.** A film's page and a review's own page do, so no poster and no title is a link, and "Read review" is a button that shows the rest of the words where they stand (`components/review-in-place.tsx`). A review that fits in four lines has no button
  - **"Follow" is a link** to `/join?next=/@username`, and so is "Sign in" in the bar and "Create account" in the one line under the sections ("Log, rate and review films. No popularity contest, no ads."). Sign-in, and the welcome step for a new person, come back to the page, which is then the whole one, with the real "Follow" on it. Nothing is followed by coming back. Only an address on this site is ever gone back to (`safeNextPath` in `lib/auth/paths.ts`)
  - **It is a different page from the signed-in one, not the same page with parts hidden.** The sign-in gate (`proxy.ts`) hands a signed-out visitor's `GET` of `/@username` or `/@username/lists/<id>` (and the same two under `/people/`) to `app/visitor`, and a signed-in person's goes where it always did. `visitorPagePath` in `lib/auth/paths.ts` names those addresses, and they are the only ones of a person that open without sign-in. Nothing under `app/visitor`, and no read behind it, takes a reader or asks who is signed in (`app/visitor/no-reader.test.ts`), so a signed-in reader's page cannot be drawn for a visitor. An address under `/visitor` asked for by name answers as if nothing were there
  - **The reads take a username and nothing else**, and each has its own fixed list of columns: `personForVisitors`, `recentLogsForVisitors` and `reviewsForVisitors` in `lib/people/public.ts`, `favouritesForVisitors` in `lib/favourites/database.ts`, `listsForVisitors` and `listForVisitors` in `lib/lists/public.ts`. The one rule for who has a public page is `PERSON_IS_PUBLIC` in `lib/people/readable.ts`: they have a username and have not hidden their page from visitors. A username nobody has, a person who has not chosen one, a person who hid their page, a list that is "only me" and an id no list has all give the same "That person isn’t here" page
  - **Nothing is kept in a cache**: the page is worked out for each request and answers `Cache-Control: private, no-store`, so a review made private is gone from the next visit
  - **Search engines are asked not to list it** (`noindex`, in the page and as an `X-Robots-Tag` header), until that is decided
  - **A limit for each network address** (`people-read-signed-out` in `RATE_LIMITS`), counted under a hash of the address. A page counts once, whether or not there is such a person. An address over it gets one line that says when to try again
  - **A block does not apply.** A block joins two accounts, and a visitor has none, so a person someone blocked can sign out and read these public parts like anyone
  - **A person can keep their page from visitors** (#321; `components/hide-from-visitors-switch.tsx`, `lib/profile/hidden.ts`). "Hide my profile from people without an account", under "Privacy" on the Account page, is off for everyone until they turn it on. It saves as it is changed, through `PUT /api/v1/me/profile/visitors`, which takes one true or false, writes `profiles.hidden_from_visitors` on the row of whoever is signed in and answers with what was saved. The column is part of `PERSON_IS_PUBLIC`, so with the switch on every read for a visitor finds nobody: `/@username`, `/people/username` and each of that person's lists give the same "That person isn’t here" page, with the same title, as a username nobody has. A signed-in reader's reads never look at the column and are as they were. The switch is not drawn on a copy of the site with no database, which has no public pages
  - **The private-log switch (decision 5 of #297) is not built.** It would take only "Recently watched" off the public page and leave reviews, favourites and public lists. If it adds `profiles.log_private`, `LOG_IS_OPEN_TO_VISITORS` in `lib/people/public.ts` is where it goes
- **Not there yet:** double bills are kept in the account and no page shows another person's. "On the record" and its calls are the owner's alone, and so is Want to watch
- Names that open a person's page: every name on People (a search result, a row of "Lately", a person under "Because you loved" and "Written this week"), a row of `/profile/following`, the writer of a review on a film page and on the review's own page, and the names on Home. A name with no page behind it (a made-up person, or a writer with no username) is plain text

### Taste story
Not on the site for now. "Play my taste" left the profile with #291, and its player was removed. What builds a story from a person's logs is still in `lib/taste/story.ts` and `lib/taste/mine.ts`, with its tests, for a later year-in-review (see `docs/LATER.md`).

Six full-screen slides, tap to move, hold to pause, arrow keys on desktop:
films watched, viewing style, top genre, hottest take, closest match, final card.

The hottest take is the film where the user's rating is furthest from the Everyone score.

### Compare link
A public page showing how two people's tastes line up. The visitor imports or signs in with an invite to see their own result. Show only what the sender chose to share.

### States every screen needs
Loading, empty, error, and signed out. An empty screen says what to do next.

---

## 5. Rules for scores and matching

Keep every number below in one config file. They are starting guesses to tune with real data.

### Everyone score

Worked out from the `logs` table every time, and kept for a minute (`EVERYONE_SCORE_CACHE`). Nothing is stored, so nothing can drift from the logs. The sums are plain functions in `lib/scores/measures.ts`, and `lib/scores/saved.ts` reads the ratings.

Which ratings count:
- One rating per person per film: their most recent finished, rated viewing, and a rating made on the site beats one that came from a file (`countedRatings` in `lib/logs/saved.ts`)
- With or without a review, and of any length
- Public and private logs alike. A private rating is one number in the score, with no name on it. Nothing else about a private log reaches anyone
- Not a film they did not finish
- Not a viewing whose public review says, by the review check's reading with the writer's own words quoted, that they did not watch or finish the film, unless the writer answered "I watched it" (`REVIEW_SAYS_NOT_WATCHED` in `lib/logs/saved.ts`, #44). The person's next viewing counts in its place, as with "Did not finish". The log and its rating are untouched

What stands in the Everyone place:
- Under `EVERYONE_MIN_RATINGS` ratings here, TMDB's average, with a line saying it is TMDB's. Under that and under `TMDB_AVERAGE_MIN_VOTES` votes on TMDB, "Not enough ratings yet"
- From `EVERYONE_MIN_RATINGS` ratings, the score below, "from N ratings". TMDB's number is never presented as ours, and the place is never blank for a film TMDB knows well

The score, and the measures against joke and bad-faith ratings (#192). They judge patterns and never one rating. None reads a review, none deletes a rating, and nobody is told: a person's rating shows on their own pages as they gave it. In order:

1. **Not before it has screened.** No rating counts until the film's first day has come: the earliest of its release date and its premieres. A film with no day counts none. The ratings are kept and count from that day.
2. **Burst hold.** When a film gets at least `BURST_MIN_RATINGS` ratings in `BURST_WINDOW_HOURS` hours, that is more than `BURST_TIMES_USUAL` times what it usually gets (read from the `BURST_USUAL_READ_FROM_DAYS` days before), and at least `BURST_NEW_AT_ONE_EXTREME_SHARE` of them are from new accounts at the same end of the scale, all of that window's ratings wait outside the score. Each joins when it is a window old.
3. **Rater weight.** A rating counts as the person's rated films over `RATER_FULL_WEIGHT_FILMS`, never under `RATER_MIN_WEIGHT` and never over 1. An account with `RATER_SPREAD_MIN_FILMS` rated films and `RATER_ONE_EXTREME_SHARE` of them at one end of the scale counts for `RATER_ONE_EXTREME_WEIGHT`. It looks at spread, not at harshness: a tough rater who uses the scale has full weight. Both mend with ordinary use.
4. **Trim.** With `EVERYONE_TRIM_MIN_RATINGS` ratings or more, `EVERYONE_TRIM_SHARE` of the weight at each end of the scale is left out.
5. **Pull toward the middle.** The score is the weighted average with TMDB's average counted in as `EVERYONE_START_RATINGS` ratings. Where TMDB has under `TMDB_AVERAGE_MIN_VOTES` votes, the site's own average stands in (`EVERYONE_FALLBACK_MEAN` until the site has `EVERYONE_SITE_MEAN_MIN_RATINGS` ratings).

The number of ratings and the chart count each person once, whatever their weight, so the score is not the plain average of the chart.

Not built: a person letting a held burst through early (the sums take the moment, and nothing supplies it), and anything that tells one person's many accounts apart.

### Taste similarity between two people

1. Find films both people rated. Require at least 10.
2. Center each person's ratings: subtract their own average rating. This handles people who rate everything high or low.
3. Compute the Pearson correlation `r` on those centered ratings.
4. Shrink it when there is little overlap: `similarity = r * n / (n + 20)`, where `n` is the number of shared films.
5. A close match has similarity of 0.5 or higher.
6. Display: `match percent = round(similarity * 100)`. Hide negative values.

Example: two people share 30 films with `r = 0.8`. Similarity is `0.8 * 30 / 50 = 0.48`. The same `r` with 180 shared films gives `0.8 * 180 / 200 = 0.72`.

This formula rarely gives numbers as high as the 94% in the demo. Decide on a display curve after testing with real exports.

### Your taste score

The score answers one question: how would this person probably rate this film? It is built in three layers, and each layer is only trusted as far as the ratings behind it go.

`film's usual rating + how tough a grader you are + a nudge from people with similar taste`

1. **The film's usual rating.** How far the film sits above or below the average of all ratings.
2. **How tough you are.** How far your ratings sit above or below what those films usually get.
3. **The nudge.** Take everyone's *surprise* on each film: their real rating minus what layers 1 and 2 guessed for them. Compare people on their surprises, on the films they share. If people whose surprises match yours were pleasantly surprised by this film, your score goes up a little; if they were let down, it goes down.

Rules:

- Every layer is pulled toward zero when there is little behind it, so one 5-star rating does not make a film look perfect, and two people with three films in common barely count for each other
- Nobody is cut off as "not a close match". A weaker match counts for less
- The result is kept between 0.5 and 5
- Imported ratings count here
- Shown once the person has rated enough films for layer 2 to mean something (a minimum in `lib/config.ts`, to be set on real imports). Below that, say how many more ratings it needs
- Under the score, say what moved it, in words: "People with taste like yours liked this more than most" or "less than most". Counts only, never names of private people

The method, the settings it was tried with, and the numbers are in `docs/MOVIELENS.md` and `research/movielens.ipynb`. The settings there were picked on MovieLens. Pick them again on real imports before anyone sees a score.

Matching between two people (above) keeps its other jobs: the People page, the match percent, and the order of a film's reviews.

### When to compute
- Recompute a user's matches after an import and in a nightly job
- Store the top 200 matches per user
- Read scores from stored results. Never compute them during a page load

### What the test found, and the bar from here

The MovieLens experiment (#11, `docs/MOVIELENS.md`) hid 20% of ratings and guessed them.

- The first formula in this file, a weighted average of close matches' ratings, gave a score for fewer than 1 in 100 hidden ratings even with 1,000 people. It is dropped
- The layered score above gave a score for every hidden rating and missed by 10 to 11% less than the film average
- Most of that came from layers 1 and 2. The nudge from similar people added 1 to 3%

So the bar for matching is no longer "beat the film average", which layers 1 and 2 clear alone. On real imports (#47), the nudge must make the score miss by less than layers 1 and 2 do without it. If it does not, tell Pranav: the score still ships as layers 1 and 2, and matching is kept for finding people.

**Verify** the MovieLens license before any use beyond research.

---

## 6. Data

### Letterboxd import

**Verify** the format against a real export before writing the parser. Expected contents of the zip:

| File | Expected columns |
|---|---|
| `ratings.csv` | Date, Name, Year, Letterboxd URI, Rating |
| `watched.csv` | Date, Name, Year, Letterboxd URI |
| `diary.csv` | Date, Name, Year, Letterboxd URI, Rating, Rewatch, Tags, Watched Date |
| `reviews.csv` | Date, Name, Year, Letterboxd URI, Rating, Rewatch, Review, Tags, Watched Date |

Rules:

- The export has no TMDB ID, so match films by title and year. Accept a year that is off by one
- Save unmatched films in a list the user can fix by hand
- **What is kept becomes the person's log.** There is no separate place for films from a file. Every dated viewing is one log with its own rating, watch date, rewatch mark, tags and review, so a film watched three times has three logs. A film with no dated viewing (only in the ratings or watched file) is one log with no watch date, never dropped (`lib/import/model.ts`)
- The export has two sources of ratings. A viewing's own rating belongs to that viewing and is never replaced. The film's rating from the ratings file goes on the newest viewing only when that viewing has none. When the two differ, the viewing's is kept and the result says how many were left out
- A review with no date goes on the newest viewing that has no words, or on a log with no watch date
- Reviews are shown as the text they are. Markup in a review from another site is never turned into HTML
- Before anything is kept, the person sees what was read, and chooses once: publish them (each keeps its watch date) or keep them private. Private is the default. The choice is recorded on each log in the same field a review written here uses (`unpublished`)
- **An import never produces activity for other people.** Every log made by an import carries that import's id. A feed, "Friends just watched", a notification, or anything else that shows what is new must leave out every log with an import id, however it was published and whatever its date
- **An import only adds.** The same file, or a newer export, adds only the logs that are not there: a log is already there when the film has one on the same day, or, for a log with no date, when the film has any log. Nothing here is changed, with one exception: a log an import made with no watch date gets its date when a later file has it. The result says how many were new and how many were here already
- The result says exactly what did not come over: ratings left out, films skipped or not found, and anything that did not fit. The films not found can be saved as a small CSV (`IMPORT_UNMATCHED_CSV_NAME`)
- Undo removes only what that import added, and puts back any date it filled in. A log made with "Log a film" is never touched
- **Undo never takes what the person made** (#358; `undoWhole` in `lib/import/whole.ts`, `undoLogs` in `lib/logs/mine.ts`). A log the import added that was changed since stays: the account marks a log as changed (`edited`) when its `updated_at` is later than its `received_at`, which is also true of a log a later import filled in. A log the import gave a watch date is put back only while it still says what the import left. A film in Want to watch goes only when the import put it there and it still carries the import's moment, so one saved before the import, or taken off and saved again, stays. A list the import made is deleted unless the person has put films of their own in it, and then only the import's films leave it
- **The account keeps what an import added, so any browser can undo it whole** (#358; `imports.record`, `lib/import/record-database.ts`, the routes under `/api/v1/me/imports`, `lib/import/record-account.ts`). An import's record (`ImportRecord` in `lib/import/trail.ts`) says what it added besides its logs: the films it put in Want to watch, the lists it made, what it put back from our own download, and the logs it gave a watch date, as they were and as it left them. Where the account keeps the log, `keepImport` works the whole record out before it writes anything, sends it with `PUT /api/v1/me/imports/:id/record`, and only writes the logs, Want to watch and the lists once that is answered. So an import that stops halfway has still left a record, which names everything it added and some things it did not get to; undo only takes what is really there and still as the import left it. The route makes the import's row when its logs have not, so an import that added no log has one too. The record is sent again when it changes: when a film that was set aside is found, and after the writes when the first try was not taken. It is at most `IMPORT_RECORD_MAX_BYTES`. Nobody but the person can read it, it is deleted with the account, and the account forgets it once the import is undone (the row stays)
- **Where undo reads what an import added**, in this order (`recordOf` in `lib/import/whole.ts`, `undoImport` in `lib/import/use-import.ts`): the account's record, asked for by the import's id before anything is touched; then this browser's own note (`lib/import/store.ts`), for an import made before the account kept records; then what the account shows of the import (`recordFromAccount`), in a browser that has neither. The last can only tell what carries the import's own moment to the millisecond: its logs, the films it saved and the lists it made. It cannot tell what our own download put back or which logs the import filled in, so those stay, the screen says so, and the browser that ran the import can still undo them. When the account does not answer and this browser has no note of its own, the undo does not start. Account and the import screen also read the records of the person's newest imports (`GET /api/v1/me/imports`), so the undo of an import made in another browser is offered with the right counts, also when it added no log
- **An undo always says what came of it** (`undoneInWords` in `lib/import/words.ts`): what was removed and from where, the logs that are back as they were, then each thing that was left and why. Before it, Account asks with what the import added, or about the watch dates when it added nothing else (`undoQuestion`). On the Account screen the "Import" section stays for as long as it has that to say, also when the undo left the person with no films
- A rating made on our site always beats an imported one
- Reject files over 20 MB, limit unzipped size, ignore unexpected files, and never extract to a path taken from the zip
- Run imports as a background job with visible progress
- Delete the uploaded file after a successful import
- Commit only made-up fixture files. Never commit a real person's export

### Other files the import reads

The import screen works out what a chosen or dropped file is, and never asks (`readPicked` in `lib/import/sources/detect.ts`). Files with a Letterboxd export's names go down the Letterboxd path. Everything else is told by what is in it. Besides a Letterboxd export it reads:

- **An IMDb ratings CSV.** Expected columns, from descriptions by people who have the file (IMDb does not document it): Const, Your Rating, Date Rated, Title, Original Title, URL, Title Type, IMDb Rating, Runtime (mins), Year, Genres, Num Votes, Release Date, Directors. **Verify** against a real file. Only films are read (`IMDB_FILM_TITLE_TYPES` in `lib/config.ts`). Each is matched by its IMDb id through TMDB, then by title and year. A list or watchlist from IMDb is refused, because it can hold films not watched
- **Our own download.** `halation.json` is checked again with Zod. A log with a TMDB id needs no matching. Every log comes back as it was: its id, date, rating, words, details, tags, and whether it was published. Want to watch and lists go back as they were, without doubling anything (favourites, double bills and calls in the file are not put back yet), and are noted on the import's undo record so undo takes back exactly those. A file with a higher `formatVersion` than `EXPORT_FORMAT_VERSION` is refused
- **A plain CSV** with a title column, and a year, rating, date and review column when they are there. The rating scale (5, 10 or 100) is guessed from the largest rating and shown
- Ratings on another scale become half stars by the one rule in `lib/import/sources/rating.ts`: out of ten is halved, so 1 becomes half a star
- A file that is none of these gets one message naming what is accepted

### TMDB

- Source for titles, years, directors, genres, runtimes, synopses, posters, and backdrops
- Cache film data in our database (`lib/films/database.ts`). Do not call TMDB on every page view
- A film is saved when somebody signed in opens it or logs it, never for only turning up in a search or having a link to it on screen. Adult content is not saved
- A film saved for a log is saved in a hurry, from TMDB alone, so an import of many new films fits in one request. It has no aspect ratio or awards until the first person opens it, and it is fetched in full then. A batch of logs (an import) reads the poster colour of the films it named once it has answered, from TMDB's image server and within `IMPORT_COLOURS_BUDGET_MS`, so a new "You on film" card is in colour the first time it is opened (`fillColoursOfLoggedFilms` in `lib/card/fill.ts`). A film logged one at a time, and a poster not read in that time, gets its colour when the film or a profile is opened
- A saved film is shown from our database. One older than `FILM_REFRESH_AFTER_DAYS` is shown as it is and refreshed after the page is sent. However many people open it at once, TMDB is asked one time. When TMDB fails or no longer has the film, the old copy stays, and the next try is `FILM_REFRESH_RETRY_AFTER_MINUTES` later. The time of the last try is kept in the film's facts. A refresh never changes the film's id
- When TMDB or our database is down, a new film's page says it did not load. "We do not have that film" is for one TMDB does not have, or that we do not show. Where there is no database, both say the second
- TMDB's terms (October 2023) do not allow keeping its data for longer than 6 months
- Show the TMDB attribution their terms require
- The API is free for non-commercial use. Ads or a paid tier need a commercial license, reported at $149 a month. **Verify** before turning on either one

### Film accent color

Each film page takes its color from the poster. When a film is added:

1. Shrink the poster and group its pixels by color
2. Skip black, white, and gray
3. Pick the strongest color left, weighing how vivid it is and how much area it covers
4. Brighten it until it has 4.5:1 contrast against `#191919`
5. Save it as `accent_hex`. Fall back to `#f78fb3` if no color qualifies

### Main tables

| Table | Key columns |
|---|---|
| `profiles` | id (the Supabase user), username (unique, lowercase, empty until chosen), display_name, about, pronouns, link, show_counts, hidden_from_visitors, avatar_url (never used: see `profile_pictures`), created_at |
| `profile_pictures` | person_id (one row a person), image (the bytes of the one WebP file the server made, at most `PROFILE_PICTURE_KEPT_MAX_BYTES`), version (sixteen characters from a hash of the bytes: it names the picture in its address), updated_at. Deleted with the profile |
| `invites` | code (unique), created_by, used_by, used_at, expires_at, created_at |
| `films` | id, tmdb_id (unique, empty for made-up films), title, original_title, year, release_date, runtime, synopsis, language, countries, poster_path, backdrop_path, accent_hex, facts (aspect ratio, colour, premiere, awards, registry year, TMDB’s public average, the cast as people with their TMDB id, character and photo path), updated_at |
| `people_credits` | film_id, role, position, name, tmdb_person_id (empty for cast: who they are is in the film’s facts, and a film saved before that has only these names, and is refreshed the next time it is opened). Unique on film, role and position |
| `film_genres` | film_id, genre, position. The app shows the first genre |
| `logs` | id (the browser chooses it), user_id, film_id, watched_on (empty when a file gives no day), rewatch, rating (may be empty), review (`''` when nothing was written, kept trimmed), review_private, spoilers, review_removed_at (set when an admin takes the words down), how_watched, cut, version_note, place, watched_with (only the author sees it), details_line (where and how they watched it, as they wrote it; only the author sees it; empty for a log from a file), did_not_finish, only_me, tags, import_id (empty for a log made in the log window), created_at (when the log says it was made), received_at (when our server got it), updated_at. One row per viewing, so a film watched twice has two rows, each with its own rating and review |
| `saved_films` | user_id, film_id, saved_at. Want to watch: a film is saved once, and only its owner ever reads it |
| `lists` | id (the browser chooses it), user_id, name, description (`''` when none), ranked, only_me (true until the owner says otherwise), created_at, updated_at |
| `list_films` | list_id, film_id, position (from 0, one film to a place), note (`''` when none), added_at. A film is in a list once |
| `favourites` | user_id, film_id, position (from 0, below `FAVOURITES_MAX`, one film to a place), created_at. A film is a favourite once |
| `double_bills` | user_id, id (the browser chooses it), first_film_id, second_film_id (never the same film), line (has words, at most `DOUBLE_BILL_LINE_MAX_CHARS`), position (from 0, below `DOUBLE_BILLS_MAX`, one bill to a place), created_at. The same two films are kept once for a person, whichever plays first |
| `record_entries` | user_id, film_id, site_guess, site_usual, site_usual_from (the site's guess, all three or none), mine (the person's call, in half stars, or empty), made_at, settled_rating and settled_at (both or neither). One row for a person and a film, and it holds a guess or a call. Its owner alone reads it |
| `follows` | follower_id, followee_id, created_at. Unique together. Who a person follows is theirs alone to read |
| `blocks` | blocker_id, blocked_id, created_at. Unique together |
| `review_checks` | log_id, prompt_version, model, text_hash, status, the four answers each with its quote, passes, tokens, checked_at. One row for a log: what the check found in its words |
| `review_appeals` | log_id, text_hash, status (`open`, `kept`, `moved`), asked_at, decided_at. A writer's "This is a review" and what a person decided |
| `review_watched` | log_id, text_hash, said_at. A writer's "I watched it" |
| `reports` | id, reporter_id, target_type (`review`, `person`), target_id, reason, status (`open`, `closed`), created_at |
| `feedback` | id, user_id, kind (`broken`, `change`, or empty), message (plain text, kept trimmed), page (the address it was sent from, from the first `/`), created_at. What people send with "Report a problem". Only admins read it, at `/admin/feedback`, and it goes when its sender's account does |
| `taste_matches` | user_id, match_id, similarity, shared_count, computed_at |
| `user_film_scores` | user_id, film_id, taste_avg, taste_count |
| `rate_limits` | name (a key of `RATE_LIMITS`), key (a hash of a person's id or of a network address, never either as it is), count, expires_at. Unique on name and key. One row is one count that is running |
| `imports` | id, user_id, status (`waiting`, `running`, `done`, `failed`), total, matched, unmatched, error, created_at |

`saved_films`, `lists`, `list_films` and `favourites` have their tables, and Want to watch and follows can be saved and read on the server (`lib/saved/database.ts`, `lib/people/follows.ts`), and both have their routes (`/api/v1/me/saved`, `/api/v1/me/following`, `/api/v1/people/:username/follow`). Lists and favourites can be saved and read on the server too (`lib/lists/database.ts`, `/api/v1/me/lists`, `lib/favourites/database.ts`, `/api/v1/me/favourites`). The list screens, "Add to a list", an import and the download use the lists routes (`lib/lists/store.ts`), and the profile and the film page use the favourites routes (`lib/favourites/store.ts`). Double bills and the record are saved and read the same way (`lib/double-bills/database.ts`, `/api/v1/me/double-bills`, `lib/calls/database.ts`, `/api/v1/me/record`). Other people's public lists and favourites can be read through `/api/v1/lists/:id` and `/api/v1/people/:username/lists` and `/favourites` (the one rule is `listIsPublicTo` in `lib/lists/public.ts`), and no screen shows them or offers the switch yet. The People page keeps a follow in the account, and every screen keeps Want to watch there (`createMySaved` in `lib/saved/store.ts`).

`taste_matches` and `user_film_scores` do not exist yet. The Everyone score has no table: it is worked out from `logs` (section 5). The tickets that need them add them.

A log is one row: a viewing with its rating, its review and its privacy. A review has no id of its own; it is its log's. A review is public when the log is not `only_me`, the review is not `review_private`, it has not been removed, and it has words. There is no table of ratings: which of a person's ratings of a film counts is worked out from their logs when it is read (#21, #192).

Deleting an account deletes the person's rows (`lib/auth/delete-account.ts`): one statement deletes the login in Supabase's `auth.users`, and every table that holds something of a person's follows through `on delete cascade`. A new table needs the same rule, and a test in `app/api/v1/me/route.test.ts` fails when a column points at a person without it. Two things stay without their name: reports they made, and invite codes, so a used code stays used. Reports about them stay too, and point at nobody. What a browser keeps is not touched.

Version two adds `forums`, `threads`, `posts`, and `forum_members`.

Database constraints, not only app code, must enforce: rating between 0.5 and 5 in half steps, a published review that has words in it after trimming, and no following yourself.

---

## 7. Design

Clean and minimal, close to Notion in feel. Posters carry the color and everything else stays quiet. The site should feel alive through motion that answers what a person does.

### Tokens

| Token | Value | Use |
|---|---|---|
| Background | `#191919` | Page |
| Raised | `#252525` | Inputs, bars, hover |
| Line | `#343434` | Dividers |
| Text | `#f1f1ef` | Main text |
| Soft text | `#a3a3a0` | Secondary text |
| Everyone | `#c8c8c5` | Always gray, on every page |
| Accent | film color, default `#f78fb3` | Your taste score, stars, match percent, main button |

- Font: Hanken Grotesk for all site text
- Poster corners 5px, buttons 6px, dialogs 12px
- Film pages tint the background with about 6% of the accent
- "Log a film" stays white on every page

### Motion
- Poster leans toward the cursor on hover
- Poster grows into the film page on click (View Transitions, with a plain fallback)
- Page color fades when the film changes
- Dots slide and numbers count up on the score reveal
- Turn all of it off when the user prefers reduced motion

The demo's moving posters are hand-drawn. Real posters are still images, so do not try to animate them.

### Writing
The voice, the words that are decided and the tests for every string are in `docs/VOICE.md`. In short:

- Say less, and never explain the interface or repeat what the screen shows
- A button names what happens: "Log a film," "Read reviews"
- Flat and exact about data, privacy, import and errors
- No slogans inside the app

### Do not copy Letterboxd
No use of their name as branding, their logo, their dots, their green, orange, and blue colors, their page layouts, or their feature names such as "Four Favorites" and "Patron." Saying "Import from Letterboxd" is fine as a plain description.

What people recognise as theirs at a glance, so none of it appears here:

- A feature called "Diary" with calendar-style rows. Ours is "Your log": rows grouped by month, each with a small poster, the title and its credit.
- A small icon under a poster to mark that a review exists. Ours shows the review's opening words.
- A row of four favorite posters at the top of a profile. Ours is "Favourites": any number of posters from one to `FAVOURITES_MAX`, with no empty slots to fill, under "Recently watched".
- A dark blue-gray page with green stars and green buttons.
- The words "Diary," "Members," "Journal," "Patron," and "I watched."
- A log form that combines a rewatch tick, half stars, and a separate heart.

Words used across the whole category are fine: "Films," "Reviews," "Log," "Lists."

### Accessibility
Keyboard access everywhere, visible focus, 44px touch targets, 4.5:1 text contrast, labels on icon buttons, and alt text on posters.

---

## 8. Tech

| Part | Choice |
|---|---|
| App | Next.js (App Router), React, TypeScript in strict mode |
| Styling | Tailwind CSS, with the tokens above as CSS variables |
| Database | Postgres on Supabase |
| Auth | Supabase Auth: Google, or an email and password. A forgotten password is reset by an emailed link |
| Schema | SQL migrations in `db/migrations/`, run by a small Go program |
| Database check | `npm run db:check`, a Go program in `db/check/` that only reads. It says whether a database is ready for the code: every file in `db/migrations/` has run, every table and column in `lib/db/schema.ts` is there, the role the app signs in as can read and write them and delete an account, and row security is on everywhere with no policies. The Deploy workflow runs it on the live database before the live site changes, and stops when it is not ready |
| Queries | Drizzle ORM. `lib/db/schema.ts` describes the tables to it, and a test compares that file with the migrations. It never makes migrations |
| Validation | Zod on every input |
| Jobs | Start with a jobs table and a scheduled worker |
| Tests | Vitest for logic, Playwright for main flows |
| Hosting | Vercel for the app, Supabase for data |
| Errors and user actions | PostHog for both |
| Matching experiment | Python notebook in `research/` |

Use current stable versions and pin them. **Verify** free-tier limits and commercial-use terms before launch.

### API

Keep scoring and matching on the server so the iOS app can reuse them. Start with JSON routes under `/api/v1`:

| Method and route | Purpose |
|---|---|
| `POST /invites/redeem` | Use an invite code |
| `POST /imports`, `GET /imports/:id` | Start an import, check progress |
| `GET /films`, `GET /films/:id` | Search, film page |
| `GET /me/logs` | Your own logs, a page at a time (`?after=`), and whose log it is |
| `POST /me/logs` | Add a log: film, date, rating, review and details. The browser chooses the id, so sending it twice saves it once. A film we do not have yet is saved from TMDB first. 503 when TMDB did not give it in time |
| `PATCH /me/logs/:id`, `DELETE /me/logs/:id` | Change or remove one of your own logs. A change answers with the saved log, and checks the review again only when its words or who can read it changed. Removing answers `{ removed: id }` and takes the review, its check and its appeal with it. Someone else's log is a 404, like one that does not exist |
| `POST /me/logs/batch` | Add, change and remove many of your own logs in one request. An import goes through here. A log whose film could not be loaded comes back as `film-unavailable`, and the rest is saved |
| `GET /me/saved` | Your own Want to watch, newest saved first, and whose list it is. Nobody else's can be asked for |
| `PUT /me/saved/:tmdbId`, `DELETE /me/saved/:tmdbId` | Save a film to watch later, or take it off. Saving twice saves once. A film we do not have yet is saved from TMDB first. 409 at `SAVED_FILMS_MAX` |
| `POST /me/saved/batch` | Add and take off up to `SAVED_BATCH_MAX` films in one request, for an import. A film that could not be saved comes back in `notSaved` with the reason, and the rest are saved |
| `GET /me/lists` | Your own lists with all their films, `LISTS_API_PAGE_SIZE` lists a page in order of id (`?after=`), and whose they are. Nobody else's can be asked for |
| `POST /me/lists` | Make a list. The browser chooses the id, so sending it twice makes it once. A new list is only yours to read. 409 at `LISTS_MAX` |
| `PATCH /me/lists/:id`, `DELETE /me/lists/:id` | Change a list's name, description or ranking, let others read it or take that back (`onlyMe`), or delete it with its films. Someone else's list is a 404, the same as one that does not exist |
| `PUT /me/lists/:id/films` | The list now holds exactly these films, in this order, with these notes: at most `LIST_FILMS_MAX`. Adding, removing, a note and a new order are all this one write. A film that could not be loaded comes back in `notSaved`, and the rest are saved |
| `GET /me/favourites` | Your own favourites, in your order, and whose they are |
| `PUT /me/favourites` | Your favourites are now exactly these films, in this order: at most `FAVOURITES_MAX`. A film that could not be loaded comes back in `notSaved`, and the rest are saved |
| `GET /me/double-bills` | Your own double bills, in your order, and whose they are |
| `PUT /me/double-bills` | Your double bills are now exactly these, in this order: at most `DOUBLE_BILLS_MAX`, each with its id, two different films and a line. A bill with a film that could not be loaded comes back in `notSaved`, and the rest are saved |
| `GET /me/record` | Your own record: the site's guesses and your calls, with the rating that settled each. Nobody else's is ever read |
| `POST /me/record/batch` | Keep and remove record entries, at most `RECORD_BATCH_MAX` in one request. A call changes until it is settled, and a settled entry is never changed. 409 at `RECORD_MAX` |
| `GET /lists/:id` | One list with its films: your own, or one its owner lets others read. One you may not read is a 404, the same as one that does not exist |
| `GET /people/:username/lists` | The lists a person lets others read, a page at a time (`?after=`). Never one that is "only me". A username nobody has and a block in either direction answer the same 404 |
| `GET /people/:username/favourites` | A person's favourites, in their order. The same 404 as above |
| `GET /people/:username/logs` | A person's public logs, newest watch day first, a page at a time (`?after=`), or one year of them (`?year=`). Each has the film, the watch day, the rating, and whether it was a rewatch, unfinished or reviewed. Never a log that is "only me", and never who it was watched with, tags or the details line. The same 404 as above |
| `GET /people/:username/shared` | "You and them": how many films the asker and this person both rated, and the first few both loved, they loved and the asker has not logged, and the two disagree on, each film with both ratings and the id of their review when the asker may read one. `?page=` is every film both rated, in alphabetical order. Only ever between the asker and the person named, only from logs that are not "only me" on both sides, and never a percentage or a score. Its own rate limit (`people-shared`), and never cached. The same 404 as above, for the asker's own username too |
| `GET /people/:username/reviews` | A person's public reviews, newest watch day first, a page at a time (`?after=`). Never a private or removed one. The same 404 as above |
| `GET /films/:filmId/reviews` | Other people's public reviews of a film (`tmdb-<id>`) in one tab (`?tab=reviews` or `thoughts`, Reviews when not said), newest watch day first, a page at a time (`?after=`). Never a private or removed one, one by a writer with no username, or one across a block. Signed-in people only. Ordering by follows and taste waits for follows and matches (#31, #51) |
| `GET /me/logs/:id/review-check` | What the review check found in one of your own public reviews: the tab (`sits`), why when that is Thoughts (`why`), your appeal (`appeal`), and the words it read as not watched (`notWatched`). No other quoted words. Someone else's log is a 404, like one that does not exist (#44) |
| `POST /me/logs/:id/review-check/appeal` | "This is a review": asks a person to decide about your text in Thoughts. Once for the same words. 409 when it is not in Thoughts |
| `POST /me/logs/:id/review-check/watched` | "I watched it": your rating counts toward the Everyone score again, until the words change |
| `GET /reviews/:id` | One review, and whether it is yours. One you may not read is a 404, the same as one that does not exist |
| `PUT` and `DELETE /reviews/:id/thanks` | Thank the writer or take it back. Refused on your own review. The names go to the writer only, one review at a time. "Not for me" is not here: it is the reader's own (#202) |
| `GET /home` | Front page |
| `GET /people/matches` | People you follow, and people with your taste |
| `GET /people/search?q=` | People by name or @username, for signed-in people only. `q` is trimmed, `PEOPLE_SEARCH_MIN_CHARS` to `PEOPLE_SEARCH_MAX_CHARS` characters, and a leading `@` means usernames only. Answers `people` (each with `username`, `displayName` and `following`) and `more`, a page at a time (`?page=`). Never a person with no username, one across a block, or the asker. Its own limit, `people-search` |
| `GET /people/lately` | The public watches of the people you follow, newest watch day first, a page at a time (`?after=`), or one person's (`?by=username`). Each has the film, the watch day, the rating, whether it was a rewatch, unfinished or reviewed, who watched it (`username`, `displayName`) and the first line of a public review without spoilers. Never a log that is "only me", and never who it was watched with, tags or the details line. A person you do not follow answers an empty page |
| `GET /me/following` | The people you follow, newest follow first, and whose list it is. Nobody else's can be asked for, and nothing says who follows a person |
| `PUT` and `DELETE /people/:username/follow` | Follow and unfollow, by username. Following twice follows once. A username nobody has, a person with no username and a block in either direction all answer the same 404. 409 at `FOLLOWS_MAX` |
| `PUT` and `DELETE /people/:username/block` | Block and unblock, by username (`lib/people/blocks.ts`). Blocking ends any follow between the two, in either direction, in the same transaction, and unblocking does not bring one back. Blocking twice blocks once, and unblocking someone who is not blocked answers the same 200. A username nobody has, a person with no username and a person who has blocked the asker all answer the same 404, and the person blocked is never told. The block is kept by account, so it stands when either changes their username. 409 at `BLOCKS_MAX`. Its own limit, `blocks-write` |
| `GET /me/blocks` | Everyone the asker has blocked, newest first, each with `username`, `displayName` and `since`. Only ever the asker's own list: no route says who has blocked a person |
| `GET /me/profile`, `PUT /me/profile` | Your own username, name and about line |
| `GET`, `PUT` and `DELETE /me/profile/picture` | Your own profile picture (#371). `PUT` takes a form with one file under `picture`, makes the kept picture from it (see "Profile pictures" under Profile) and answers `{ picture }`, the name it is saved under. `DELETE` removes it and answers `{ picture: null }`. `GET` is the WebP file. Its own limit for writes, `picture-write` |
| `GET /people/:username/picture` | A person's profile picture, as a WebP file. The one route under `/api/v1` a visitor who is not signed in may use, because a public page shows it. A signed-in reader gets it unless a block stands between the two, and a visitor unless the person hid their page from visitors. Every refusal, and a person with no picture, is the same 404. Limits `picture-read` and, by network address, `picture-read-signed-out` |
| `POST /me/profile/skip` | Get a random username, for a person who skips the welcome step |
| `PUT /me/profile/visitors` | Hide your profile, favourites and lists from visitors without an account, or show them again. Takes `{ hiddenFromVisitors }` and answers with what was saved |
| `GET /me/taste` | Taste card and story data |
| `POST /reports` | Report a review (by its id) or a person (by username), with a reason in plain text. Reporting the same one again while the first report is open saves nothing new. The answer is the same whether or not the review or person can be found, so a report tells nobody what exists. Refused on yourself and your own review. The person reported is never told |
| `POST /feedback` | "Report a problem", at the foot of every signed-in page: one message in plain text, up to `FEEDBACK_MAX_CHARS`, with the page it was sent from and, if the person says, whether something is broken or they would change something. Kept in the database and sent nowhere else. Admins read it at `/admin/feedback`, the newest first |
| `GET /admin/reports` | Admins only. The oldest open reports, with who reported and what each is about. Never words their writer keeps private: such a log is named with its writer and no words |
| `POST /admin/reviews/:id/remove` | Admins only. Take a review's words down, so only its writer reads them, whatever they change the words to later. The log and its rating stay, and the Everyone score does not change |
| `GET /admin/review-checks` and `POST /admin/review-checks/run` | Admins only. The newest checks with their answers, and the catch-up: it asks about public reviews with no answers, the oldest first, `REVIEW_CHECK_CATCH_UP_MAX` at a time, and stops at the day's cap leaving the rest as they were. Reviews that came in a file are checked this way |
| `GET /admin/review-appeals`, `POST /admin/review-appeals/:id`, `GET /admin/review-appeals/cases` | Admins only. The open appeals, a ruling on one (`moved` or `kept`), and the rulings that overturned the check as test cases |
| `POST /admin/people/:username/picture/remove` | Admins only. Delete a person's profile picture, so their initial is drawn again. The rest of the profile stays |
| `POST /admin/reports/:id/close` | Admins only. Close a report with what was decided: `review-removed` (refused while the review is still up) or `no-action` |
| `DELETE /me` | Delete your own account and everything in it, and sign out of this browser. The body carries the username, typed out: any other username gets a 400 and nothing changes |
| `GET /me/export` | Data export |

### Security and privacy

- Check permissions on the server for every request, and turn on row-level security in Supabase
- Private reviews are visible only to their author, including through the API
- A log marked "Only you can see this" is visible only to its author, including through the API. Its rating counts toward the film's Everyone score as one number with no name on it, and toward its author's own Your taste score. Its rating and review are never shown to anyone else
- Limit the rate of sign-in, password reset, invite, import, review, and report requests. The limits are `RATE_LIMITS` in `lib/config.ts`, counted in the `rate_limits` table by `lib/limits`. Over a limit a route answers 429 with `Retry-After` and a line that says when to try again. Invites get theirs when their routes exist
- Admins are the Supabase user ids in the server's `ADMIN_USER_IDS`. To anyone else every address under `/api/v1/admin` and `/admin` is a 404, whether or not a route is there. Each admin write is one line in the server's log until the database has a table for them (#35)
- Render reviews as text, never as HTML
- A profile picture is never the file a person sent. The server reads the file by its bytes, refuses what is not a JPEG, PNG or WebP within the limits, and keeps a new file it drew itself, with nothing in it but pixels (`lib/profile/picture.ts`)
- Never expose which private users make up a taste score. Show counts only
- Blocked people cannot see or interact with each other, and do not appear as matches
- Never sell taste data. Say so at sign-up
- Require users to be at least 13, and publish a privacy policy and terms before the beta

---

## 9. Repo, team, and tickets

The first draft of this brief had a repo layout, a team table, a timeline, and a ticket list here. The team replaced them:

- How we work, branch names, and pull requests: `CONTRIBUTING.md`
- Sprint goals and dates: `docs/SPRINTS.md`
- Tickets: GitHub issues, grouped by sprint milestone

Sections 10 and 11 were removed for the same reason.

---

## 12. Definition of done

- Meets every acceptance criterion on the ticket
- Works at 360px wide and on desktop
- Has loading, empty, and error states
- Has tests for logic, and permission checks on the server
- Reviewed by one teammate
- Checked on a preview link when the change is one to see (CONTRIBUTING, "Deploying")

---

## 13. What we measure

| Question | Event or number |
|---|---|
| Does the import work? | Imports started, finished, and percent of films matched |
| Do people like their matches? | Percent who follow at least 3 people on day one |
| Do they share? | Taste cards played, compare links copied and opened |
| Do they come back? | Of people who log one film, the percent who log a second within 30 days |
| Do they write? | Percent of logs with a published review |

Start the iOS app when about 40% of people log a second film within 30 days and users ask for an app on their own. The 40% is a starting guess.

---

## 14. Launch and growth

1. **First 30:** message people who write long, thoughtful Letterboxd reviews with few likes. Mention the specific review. No copy-paste messages.
2. **First 300:** focus on one niche, such as horror, so ratings overlap and the taste score works sooner.
3. **First 3,000:** post the build story on TikTok and share taste cards. Aim for the weeks before the Oscars.

On Reddit, read each community's promotion rules and ask the moderators before posting a link.

**Timing:** The New York Times announced a deal to buy Letterboxd in December 2026, expected to close in early 2027. Some users have said they are worried about ads and paywalls.

**Similar products to study:** Letterboxd, Criticker, Flick, MoviePal, LikeMinds, MatchLetter, Refract. Several already offer Letterboxd import or taste matching. The edge here is the mix of two scores, required reviews, and discussion kept apart.

---

## 15. Biggest risks

| Risk | What we do |
|---|---|
| Matching adds little to the taste score | Tested on MovieLens (`docs/MOVIELENS.md`): it adds 1 to 3%. Test again on real imports (#47) before relying on it |
| Too few ratings for scores to show | Start in one niche and show clear "not enough" states |
| People stay on Letterboxd | Make import and logging fast, and add export so they can use both |
| Joke reviews return as long filler | No like counts to write for, and nothing ordered by popularity. Then the AI check in version two |
| Abuse in reviews or forums | Report, block, and removal exist before the beta |
| Film data costs money after launch | Confirm the TMDB license before a paid tier. Its free use is non-commercial only |
| Four people, too much scope | Version one only. New ideas go in `docs/LATER.md` |

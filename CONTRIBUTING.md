# How we work

New to this? Read this page once. It takes five minutes.

## From ticket to merged

1. **Pick a ticket.** Open the current sprint's milestone on GitHub, choose an open issue, and assign yourself.
2. **Make a branch** from an up-to-date `main`, named with the issue number and a few words:
   ```
   git checkout main && git pull
   git checkout -b 16-films-grid
   ```
3. **Build it.** Commit as often as you like.
4. **Check it** before you push. This runs the same checks as GitHub:
   ```
   npm run check
   ```
   Changed something in `db/` or `lib/db/`? Run `npm run db:test` too. Changed signing in, profiles or logs? Run `npm run test:account` too.
5. **Open a pull request.** Write `Closes #16` in the description so the issue closes when it merges. Add a screenshot for anything visual.
6. **Get one review.** Ask in the group chat. Fix what the reviewer asks for, or explain why not.
7. **Merge** with "Squash and merge" once the checks are green and you have an approval.

## Rules

- Never push to `main`. Everything goes through a pull request.
- Keep pull requests small. One ticket, one pull request. If it is growing past a few hundred lines, split it.
- Review other people's pull requests within a day. A waiting pull request blocks a teammate.
- Never commit secrets. Keys go in `.env.local`, and every new variable gets a line in `.env.example`.
- Never commit a real person's Letterboxd export. Test files must be made up.
- Have an idea that is not in a ticket? Add it to `docs/LATER.md` and keep going.

## Reviewing

You do not need to be an expert to review. Check these:

- Does it do what the ticket says?
- Did you run it on a phone-sized screen? Ask for a preview link when the change is one to see (see "Deploying")
- Is there anything you do not understand? Ask. If you cannot follow it, the next person will not either.

## Definition of done

- Meets every "Done when" item on the ticket
- Works at 360px wide and on desktop
- Has loading, empty, and error states where the screen needs them
- Has tests for logic, and permission checks on the server
- Reviewed by one teammate, and checked on a preview link when the change is one to see

## Deploying

Vercel does not build on every push. The free plan allows a set number of builds a day, and a build for each push used them up. The `Deploy` workflow on GitHub is the only way the site is deployed.

- **A preview link for your branch:** on GitHub open Actions, pick Deploy, press "Run workflow", choose your branch and "preview". The link is in the run's summary. Or run `gh workflow run deploy.yml --ref <your branch>`.
- **The live site:** Pranav publishes a GitHub release, and that release goes live. Running the workflow on `main` with "live" does the same without a release.

### Supabase settings for sign-in emails

"Forgot password?" (#340) needs these set by hand in the Supabase dashboard, on `halation-dev` and again on `halation-prod`. Nothing in the code sets them, and nothing in the tests needs them: `npm run test:account` uses a made-up sign-in server. Ask Pranav before you change a project's settings.

1. **Authentication, URL Configuration, Redirect URLs.** Add the address of the route the emailed link comes back to, for every address the site runs at:
   - the live site: `https://<the live address>/auth/recover**`
   - preview links: `https://*-<the Vercel team>.vercel.app/auth/recover**`
   - laptops, on `halation-dev` only: `http://localhost:3000/auth/recover**`

   The `**` is needed, because the link carries `?next=` after the path. An address that is not listed is replaced by the Site URL, and the link then opens the home page instead of the reset.
2. **Authentication, Emails, Templates, "Reset password".** The link in the template has to point at our route with the token in it, not at Supabase's own `{{ .ConfirmationURL }}`:

   ```html
   <h2>Set a new password</h2>
   <p>Someone asked to set a new password for your Halation account. If it was you, open this link.</p>
   <p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}">Set a new password</a></p>
   <p>If it wasn't you, ignore this email. Your password stays as it is.</p>
   ```

   `{{ .RedirectTo }}` is the address `askForResetLink` (`app/join/actions.ts`) sends, which always ends in `?next=...`, so `&token_hash=` follows it. With the default template the link opens "That link has expired": `app/auth/recover/route.ts` only reads `token_hash`.
3. **Authentication, Emails, SMTP Settings.** Supabase's built-in sender only writes to the project's own team members and sends a few emails an hour. Real people need custom SMTP turned on, with a sender on our own domain. The same sender is what email confirmation waits for.
4. **Authentication, Rate Limits.** "Rate limit for sending emails" is Supabase's own cap on every email the project sends in an hour. Our limits (`password-reset-address` and `password-reset-email` in `lib/config.ts`) come first and are per address and per email. Over Supabase's cap the form still gives its one answer and no email is sent.
5. **Leave these as they are:** "Secure password change" off and "Require current password when updating" off (Authentication, Sign In / Providers, Email). The site checks the current password itself (`changePassword` in `app/(app)/profile/account/actions.ts`), and with the first one on, a change from Account fails for anyone signed in for more than a day. "Email OTP Expiration" on the same screen is how long a reset link lasts: an hour is the default.

To try it on `halation-dev` once the settings are in: sign up with an email you can read, sign out, press "Forgot password?", and open the link.

### Migrations and the live database

There are two databases: `halation-dev`, which all four of us share, and the live site's. A migration reaches them in this order.

1. **In the pull request** it is only a file. `npm run db:test` runs it on a temporary Postgres, on your laptop and on GitHub. Nothing shared changes.
2. **After the merge, whoever wrote it** tells the group chat, then runs `npm run db:migrate` on `halation-dev` ([Change the database](README.md#change-the-database)). Then `npm run db:check` should say "Ready."
3. **Before a release, Pranav** runs `npm run db:migrate` on the live database. Nobody else has its address. Migrations run before the code that needs them goes live, so write each one so that the code already live still works after it: add a column first, and remove one only in a later release.
4. **The Deploy workflow checks.** Before the live site changes it runs `npm run db:check` on the live database and stops when the database is not ready. The run's log lists what is missing, such as a migration that has not run. Run step 3, then run the workflow again.

`npm run db:check` only reads: it asks everything inside a read-only transaction, and never prints the address or the password. It looks at four things:

- every file in `db/migrations/` has run,
- every table and column in `lib/db/schema.ts` is there,
- the role the app signs in as can read and write those tables, is not held back by row security, and can delete an account,
- row security is on for every table with no policies, so the public key reaches nothing.

To check a database other than the one in `.env.local`, set `DATABASE_URL` for that one command. The workflow reads the live address from the settings Vercel hands it. If `DATABASE_URL` is marked Sensitive in Vercel, the workflow cannot read it: it says so in the run's summary and deploys without the check.

## Where things go

| Folder | What lives there |
|---|---|
| `app/` | Pages and API routes |
| `components/` | Shared UI |
| `lib/` | Logic: scores, import, TMDB. `lib/config.ts` holds every product number |
| `db/` | The database tables as SQL migrations, the small Go program that runs them, and the one that adds made-up data (`db/seed/`). See [Change the database](README.md#change-the-database) |
| `tests/e2e/` | Playwright tests. Unit tests sit next to the code as `name.test.ts` |
| `tests/account/` | Playwright tests of the site with accounts and a database: `npm run test:account`. See [Tests with accounts](#tests-with-accounts) |
| `research/` | The MovieLens experiment |
| `design/` | `demo.html`, the visual reference |
| `docs/` | The brief, the sprint plan, and the ideas list |

Some folders do not exist yet. The first ticket that needs one creates it.

## Tests with accounts

`npm run test:account` starts a temporary Postgres, a made-up sign-in server and a build of the site, and runs every file in `tests/account/` against them in a browser. All the files share that one database, so:

- **A test uses people and films of its own**, and its file signs in from a network address of its own (sign-ins are limited by address). Before you pick TMDB ids or an address, search the folder for the ones in use.
- **Wait for the thing the next step depends on**: the answer to the request, the row in the database, the words on the screen. Never a fixed pause, a longer timeout or a retry. A test that fails now and then has found something. Three such failures in one week were each a bug in the site.
- **No test asks anything of the outside world.** There is no TMDB token, as on GitHub, so a test puts its films in the database first. The review check has no key, so a test stores a check as the check itself would.

The files named `whole-path-*.spec.ts` each walk one path a new person takes, from the first page to the last (#274). `tests/account/whole-path.ts` gives them people, films and browsers that are new on every run and are deleted when the test ends, and fails the test if a row of theirs is left behind. It keeps these for them, so do not use them elsewhere:

| What | Kept for the whole-path tests |
|---|---|
| TMDB ids | Every id of nine digits from 990,000,000 to 998,999,999. The first thousand are films shared between runs, and the rest are handed out a hundred to a run |
| Network addresses | 198.51.100.0/24 |
| Usernames | Those that start with `wp_` |
| Rows kept by hand | Places 14 to 20 of `SEEN_CANON` and 0 to 5 of `SEEN_FESTIVALS` |
| Ports | 3102, a second copy of the site whose TMDB is made up (`tests/account/fake-tmdb.mts`), for the Letterboxd import |

To run some of the files, or to run them many times and catch a test that fails now and then:

```
ONLY=whole-path npm run test:account             # the files with "whole-path" in their names
ONLY=whole-path REPEAT=10 npm run test:account   # each of their tests ten times, on one database
```

`REPEAT` only works for tests that are new people and films on every run, which the whole-path tests are and most older files are not.

**How long it may take.** On GitHub the `npm run test:account` step takes about five minutes, and Go stops it at ten. Keep it under seven. A pull request that takes it past that splits a file, or makes a slow test cheaper, before it merges. The step's time is on the run's page, under the `database` job.

## Writing a protected route

The browser never talks to our tables. It calls our routes, and only our server reads and writes the database.

The database will not catch a forgotten check. Row-level security is on for every table with no policies, so the public Supabase key can read nothing. But our server's own database connection skips row-level security. If a route forgets to check who is asking, anyone can use it.

So every route under `app/api/` checks for itself, in this order:

```ts
// app/api/v1/me/logs/[id]/route.ts
import { z } from "zod";
import { check, refuse, sentBody } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithLogs, DATE_NEEDED, logNotFound, refuseChangedAccount, tooMuchText } from "@/lib/logs/answers";
import { RATING_NEEDED } from "@/lib/logs/log";
import { changeLog } from "@/lib/logs/saved";
import { idSchema, logChangeSchema, type LogAnswer } from "@/lib/logs/wire";

const paramsSchema = z.object({ id: idSchema });
type Context = { params: Promise<{ id: string }> };

/** Changes one of the signed-in person's own logs. Only the fields that are sent change. */
export async function PATCH(request: Request, { params }: Context) {
  // 1. Who is asking? Signed out gets a 401.
  const user = await requireUser();
  if (user instanceof Response) return user;

  // Are they over the limit for writes? A 429 that says when to try again.
  const over = await refuseOverLimit("logs-write", user.id);
  if (over) return over;

  // 2. Is this browser still showing the log of the person who is signed in?
  const changedAccount = refuseChangedAccount(request, user.id);
  if (changedAccount) return changedAccount;

  // 3. Is what they sent valid? This covers the address and the body.
  const log = check(paramsSchema, await params);
  if (log instanceof Response) return log;
  const change = check(logChangeSchema, await sentBody(request));
  if (change instanceof Response) return change;

  // 4. Do the work, as user.id. A log that is someone else's is not found, like one that does not exist.
  return answerWithLogs(async () => {
    const changed = await changeLog(user.id, log.id, change);
    if (changed === null) return logNotFound();
    if (changed === "needs-rating") return refuse(400, RATING_NEEDED);
    if (changed === "needs-date") return refuse(400, DATE_NEEDED);
    if (changed === "too-much-text") return tooMuchText();
    return Response.json({ log: changed } satisfies LogAnswer);
  });
}
```

- Take the user's id from `requireUser()`. Never take it from the address, the body, or a header. The browser can send any id it likes.
- `requireUser()` says who is asking, not what they may see. When you load something private, also check that it belongs to `user.id`. `changeLog` does that by putting `user_id = user.id` in the statement itself.
- "Not found" and "not yours" get the same 404, so nobody can learn that someone else's log exists.
- Step 2 is only for routes that write what a page read earlier. The page sends back the id `GET /api/v1/me/logs` gave it, in the `X-Signed-In-As` header. It is a check before the write, never who the write is for.
- `lib/api/answers.ts` has the answers every route shares: `check` for a body of the wrong shape, and `answerWith` for a database that fails or is not there.
- Without Supabase keys there are no users, so these routes answer 401 on your laptop. Add the keys and sign in to try them.

### Rate limits

Every route that writes, or that asks TMDB for something, counts the request toward a limit, right after it knows who is asking. A new route takes two steps:

1. Add a line to `RATE_LIMITS` in `lib/config.ts`: a name, how many, and in how many seconds. Say in a comment why that number. Or use a limit that is already there, when the new route does the same kind of work.
2. Ask in the route:

```ts
const over = await refuseOverLimit("logs-write", user.id);
if (over) return over;
```

- The answer is a 429 with a `Retry-After` header and one line that says when to try again. A server action has no status to give, so it calls `overLimit`, which gives the seconds to wait, and puts `tooManyLine(seconds)` in its own answer.
- Give the person's id from `requireUser()`. An admin route asks after `requireAdmin()`, with the name `"admin"`, so anyone else still gets its 404. Give `null` only when nobody is signed in yet: the request is then counted against the network address it came from.
- When one request can cost a lot, count what it costs: `{ cost: films.length }`.
- The counts are rows in the `rate_limits` table, because the copies of the server share nothing else. They hold a hash, never a person's id or an address. On a copy with no database nothing is limited.
- When the database cannot keep count, the request goes through and the server's log says so. A limit must never be the reason the site is down. Pass `{ whenDown: "refuse" }` only where letting everything through is worse, and say why in a comment.

## Contributing from outside the team

You are welcome here. To keep your time from being wasted, we only take outside work on tasks that are already decided.

### Which issues you can take

Only issues with the [`open to contributors`](https://github.com/THEpranavsomalraju/halation/labels/open%20to%20contributors) label. Each one says which files to change, the exact words that appear on screen, where the numbers go, what is out of scope, and how to check it. Other issues are either waiting on a decision or belong to someone on the team, even when they look free.

Have an idea that is not an issue? Open an issue and describe it. Please do not build it first: a pull request for something we have not agreed to will be closed, however good the code is.

### How to take one

1. Comment on the issue saying you would like it. Wait for a reply before you start, so two people never build the same thing.
2. Fork the repository and make a branch named `<issue number>-<short-name>`.
3. If you go quiet for a week, we may hand the issue to someone else.

### Run the app without an invite

You do not need a database invite or any key. This starts the app already signed in, with made-up films:

```
npm install
NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY= npm run dev
```

To see real films and posters, make a free account at themoviedb.org and put your own "API Read Access Token" in `.env.local` as `TMDB_READ_TOKEN`. Never commit it.

### What your pull request needs

- `Closes #<number>` and only what that issue asks for. No refactors, renames, reformatting or new packages on the side. If you think the issue is wrong, say so in a comment on it and wait.
- `npm run check` passing.
- A screenshot at 360px wide and on desktop for anything visual.
- A short, honest note on where an AI assistant was used. Using one is fine. You must have read and run every line, and be able to explain it.
- The rules in [`AGENTS.md`](AGENTS.md) followed. The ones outside pull requests break most often:
  - Every product number goes in `lib/config.ts`.
  - Colors come from the tokens in `app/globals.css`.
  - Input is validated on the server with Zod.
  - Test data is made up.
  - No Letterboxd branding, layouts or feature names.

### What happens next

GitHub holds the checks on a first pull request until someone on the team approves the run, so they will not start straight away. A team member reviews within a few days. Expect to be asked for changes, and expect small ones to be made for you when that is faster.

## Stuck?

Ask in the group chat after 30 minutes of being stuck. Say what you tried. Everyone here is learning, and asking early is faster than guessing.

## Using an AI assistant

Go ahead. `AGENTS.md` gives it the project rules, whichever assistant you use. You are still responsible for the code: read it, run it, and be able to explain it in review.

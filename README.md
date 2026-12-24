# Halation

A place to log, rate, and review films, for people who want reviews that give reasons.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer and git.

```
git clone https://github.com/THEpranavsomalraju/halation.git
cd halation
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. You should see the app name on a dark page.

## Keys and accounts

`.env.example` already holds the two public values for the development database, so the `cp` step above is all you need to run the app.

| Service | What it is for | How you get in |
|---|---|---|
| Supabase, `halation-dev` | Database and sign-in for laptops and preview links | Ask Pranav for an invite to the Supabase organization |
| Supabase, `halation-prod` | Database and sign-in for the live site | Same invite. Its keys live in Vercel only |
| Vercel, `halation` | Hosts the live site and preview links | Nothing to set up. See "Deploying" in `CONTRIBUTING.md` |
| Claude API | The review check (#44): reads each public review once and answers what is in it. In shadow: only admins see the answers | Not needed on your machine. With no `ANTHROPIC_API_KEY` the check is off. The key lives in Vercel only |

To look a key up yourself: Supabase dashboard, pick the project, then Project Settings, API Keys. Only the URL and the publishable key may be committed. A secret key goes in your own `.env.local` and nowhere else.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app |
| `npm run check` | Run the checks GitHub runs on the app: types, lint, tests, build |
| `npm run test:watch` | Re-run tests as you edit |
| `npm run test:e2e` | Open a real browser and click through the app. The first time, run `npx playwright install chromium` |
| `npm run db:migrate` | Bring the database up to date. See [Change the database](#change-the-database) |
| `npm run db:check` | Say whether a database is ready for the code: every migration has run, and the tables and rights the app needs are there. It only reads |
| `npm run db:test` | Test the database rules, the programs that change it, and the driver the app uses, on a temporary Postgres |
| `npm run test:account` | Click through signing in, choosing a name and logging a film, on a temporary Postgres and a made-up sign-in. It builds the app first |
| `npm run seed` | Fill a development database with the demo's made-up films, people and reviews. See [Fill the database](#fill-the-database) |

## Change the database

You only need this when your ticket adds or changes a table. The tables are written in SQL, in numbered files in `db/migrations/`. A small [Go](https://go.dev/dl/) program runs the ones a database does not have yet. Go is needed for `db:migrate`, `db:check`, `db:test`, `test:account` and `seed`, and nothing else.

To add a migration:

1. Make a new file in `db/migrations/` with the next number and a short name, such as `00003_add_forums.sql`. Never edit or renumber a file that is already on `main`: databases that ran it will not run it again.
2. Write the change under `-- +goose Up`, and how to undo it under `-- +goose Down`. Look at `00001_first_tables.sql` for the shape. A new table needs its `enable row level security` line, or anyone with the public key could read it.
3. Run `npm run db:test`. It starts its own Postgres, runs every migration, and removes it all again. It does not need Docker or a Supabase login. The first run downloads Postgres and takes a little longer.
4. Make the same change in `lib/db/schema.ts`, the tables as the app's queries see them. `npm run check` compares it with the migrations, and names each line that differs.
5. Once the tests pass, put `DATABASE_URL` in your `.env.local` (`.env.example` says where to find it) and run `npm run db:migrate`. It names the database it is about to change, then the migrations it ran.

6. Run `npm run db:check`. It reads the same `DATABASE_URL`, changes nothing, and says "Ready." or lists what is missing.

**All four of us share `halation-dev`.** Step 5 changes it for everyone, and there is no undo command. Always do step 3 first, and tell the group chat before you do step 5.

The app reads and writes rows with [Drizzle](https://orm.drizzle.team), through `getDatabase()` in `lib/db/index.ts`. The SQL files are the only place the tables are described, so do not use Drizzle's own `generate`, `migrate` or `push` commands. To test a query, use the temporary database in `lib/db/test-database.ts`.

A few numbers from `lib/config.ts`, such as the rating steps, are also written in the SQL, because the database enforces them itself. Changing one in `lib/config.ts` needs a migration too. `npm run db:test` fails when the two differ.

## Fill the database

`npm run seed` puts the demo's 12 films, 6 people and their logs in a database, so there is something to look at. All of it is made up, so it only runs on a Supabase on your own computer or on `halation-dev`. It refuses every other address, the live site's included.

1. Run the migrations first, as in [Change the database](#change-the-database). The seed uses the same `DATABASE_URL`, and needs Go too.
2. Tell the group chat, because all four of us share `halation-dev`.
3. Run `npm run seed`. It names the database, then what it added.

It only adds. Running it again leaves every row that is already there as it is. When a real person has the username of a made-up one, that made-up person and their logs are left out. Nobody can sign in as a made-up person.

The data is a copy of `lib/demo`, in `db/seed/demo.json`. Change both together: `npm run check` fails when they differ.

## Start here

1. See what we are building: open `design/demo.html` in your browser and click around.
2. Read [how we work](CONTRIBUTING.md).
3. Read the [sprint plan](docs/SPRINTS.md), then pick a ticket from the current sprint's milestone under Issues.

Not on the team? You are welcome to help. Read [Contributing from outside the team](CONTRIBUTING.md#contributing-from-outside-the-team) first: it says which issues are open to you.

The full product brief is in [docs/PROJECT.md](docs/PROJECT.md).

## Built with

Next.js, React, TypeScript, Tailwind CSS, and Vitest. Supabase holds the database and sign-in. The database tables are SQL migrations, run by a small Go program, and the app queries them with Drizzle. Another Go program fills them with made-up data.

Film data will come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

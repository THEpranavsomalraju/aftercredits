# Aftercredits

A place to log, rate, and review films, for people who want reviews that give reasons.

Aftercredits is a working name.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer and git.

```
git clone https://github.com/THEpranavsomalraju/aftercredits.git
cd aftercredits
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. You should see the app name on a dark page.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app |
| `npm run check` | Run every check that GitHub runs: types, lint, tests, build |
| `npm run test:watch` | Re-run tests as you edit |

## Start here

1. See what we are building: open `design/demo.html` in your browser and click around.
2. Read [how we work](CONTRIBUTING.md).
3. Read the [sprint plan](docs/SPRINTS.md), then pick a ticket from the current sprint's milestone under Issues.

The full product brief is in [docs/PROJECT.md](docs/PROJECT.md).

## Built with

Next.js, React, TypeScript, Tailwind CSS, and Vitest. Supabase (database and sign-in) and Drizzle arrive in sprint 0.

Film data will come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

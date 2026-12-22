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
| Vercel, `halation` | Hosts the live site and a preview link for each pull request | Nothing to do. Links appear on your pull request |

To look a key up yourself: Supabase dashboard, pick the project, then Project Settings, API Keys. Only the URL and the publishable key may be committed. A secret key goes in your own `.env.local` and nowhere else.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app |
| `npm run check` | Run every check that GitHub runs: types, lint, tests, build |
| `npm run test:watch` | Re-run tests as you edit |
| `npm run test:e2e` | Open a real browser and click through the app. The first time, run `npx playwright install chromium` |

## Start here

1. See what we are building: open `design/demo.html` in your browser and click around.
2. Read [how we work](CONTRIBUTING.md).
3. Read the [sprint plan](docs/SPRINTS.md), then pick a ticket from the current sprint's milestone under Issues.

Not on the team? You are welcome to help. Read [Contributing from outside the team](CONTRIBUTING.md#contributing-from-outside-the-team) first: it says which issues are open to you.

The full product brief is in [docs/PROJECT.md](docs/PROJECT.md).

## Built with

Next.js, React, TypeScript, Tailwind CSS, and Vitest. Supabase (database and sign-in) and Drizzle arrive in sprint 0.

Film data will come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.

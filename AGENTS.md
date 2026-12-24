# Project rules for AI assistants

Most AI coding assistants read this file on their own. Claude Code reads `CLAUDE.md`, which points here. Change the rules in this file only.

This is a film logging and review site built by four students. Favor clear code over clever code.

## Read first

- `docs/PROJECT.md`: what the app is and how it behaves
- `design/demo.html`: how it looks and moves. Open it in a browser
- `docs/SPRINTS.md`: what we are building now
- `docs/VOICE.md`: how the site's text is written
- `CONTRIBUTING.md`: how work gets merged

## Rules

- Work on one GitHub issue at a time, in a branch named `<issue number>-<short-name>`, and open a pull request that says `Closes #<number>`.
- Before you start an issue, check that it is assigned to the person you work for and that no pull request for it is open.
- Run `npm run check` before you say the work is finished.
- Build only what the issue asks for. Put other ideas in `docs/LATER.md`.
- Every product number (review length, score thresholds) comes from `lib/config.ts`. Never write one inline.
- Colors come from the tokens in `app/globals.css`. The Everyone score is always gray. The accent color is for the Your taste score, stars, and the main button.
- Validate every input on the server with Zod, and check permissions on the server for every request.
- Name each column in a database write, and answer with the row that was saved, not with what the browser sent.
- Never edit a migration that is on `main`. Add the next numbered file in `db/migrations/`, and run `npm run db:test`.
- When you move something from the browser to the database, never show, copy or delete what the browser kept without asking. It may be another person's.
- Render reviews as text, never as HTML.
- Text a visitor reads follows `docs/VOICE.md`.
- Never commit secrets or a real person's Letterboxd export.
- Do not scrape Letterboxd. Its data only comes from a file the user uploads.
- The demo's films, people, and scores are made up. Use them as seed data only.
- Do not copy Letterboxd's branding, colors, layouts, or feature names.
- Turn motion off when the user prefers reduced motion.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app at http://localhost:3000 |
| `npm run check` | Type check, lint, tests, and build |
| `npm run test:watch` | Re-run tests as you edit |
| `npm run test:e2e` | Run the browser tests in `tests/e2e/` |
| `npm run db:test` | Test the Go programs and migrations in `db/`, and the database driver the app uses, on a temporary Postgres. Needs Go |
| `npm run db:check` | Say whether the database in `DATABASE_URL` is ready for this code: migrations, tables and columns, the app's role, row security. It only reads. The Deploy workflow runs it before the live site changes. Needs Go |
| `npm run test:account` | Run the signed-in browser tests in `tests/account/`, on a temporary Postgres and a made-up sign-in. Needs Go |
| `npm run db:migrate` | Run new migrations on the database in `DATABASE_URL`. The team shares it, so ask before you run this |
| `npm run seed` | Add the demo's made-up data to the database in `DATABASE_URL`. The team shares it, so ask before you run this |

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

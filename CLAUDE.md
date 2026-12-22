# Project rules for AI assistants

@AGENTS.md

This is a film logging and review site built by four students. Favor clear code over clever code.

## Read first

- `docs/PROJECT.md`: what the app is and how it behaves
- `design/demo.html`: how it looks and moves. Open it in a browser
- `docs/SPRINTS.md`: what we are building now
- `CONTRIBUTING.md`: how work gets merged

## Rules

- Work on one GitHub issue at a time, in a branch named `<issue number>-<short-name>`, and open a pull request that says `Closes #<number>`.
- Run `npm run check` before you say the work is finished.
- Build only what the issue asks for. Put other ideas in `docs/LATER.md`.
- Every product number (review length, score thresholds) comes from `lib/config.ts`. Never write one inline.
- Colors come from the tokens in `app/globals.css`. The Everyone score is always gray. The accent color is for the Your taste score, stars, and the main button.
- Validate every input on the server with Zod, and check permissions on the server for every request.
- Render reviews as text, never as HTML.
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

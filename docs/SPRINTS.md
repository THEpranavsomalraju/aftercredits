# Sprints

We work in one-week sprints. Each sprint has one goal that we can demo at the end. Tickets live in GitHub issues, grouped by sprint milestone.

## The weekly rhythm

| When | What | How long |
|---|---|---|
| Monday | **Planning.** Read the sprint goal, then each person picks tickets and assigns themselves | 30 minutes |
| Every day | **Check-in** in the group chat: what I did, what I am doing next, what is blocking me | 2 minutes, written |
| Sunday | **Demo.** Everyone shows what they finished, running on the preview link | 20 minutes |
| Sunday | **Retro.** One thing that went well, one thing to change next week | 10 minutes |

Pick the exact meeting times at the first planning.

Rules that keep this working:

- **Pick your own tickets.** Nobody is assigned work in advance. Take what you want to learn or what you are good at.
- **One ticket in progress per person.** Finish it or hand it off before starting another.
- **A ticket is done when it is merged** and meets the definition of done in `CONTRIBUTING.md`.
- **Unfinished tickets move to the next sprint.** That is normal. After sprint 1 we will know how much we finish in a week, and we will plan the later sprints to that number.
- **Blocked for more than a day?** Add the `blocked` label and say so in the chat.

## The plan

| Sprint | Dates | Goal: at the demo we can... |
|---|---|---|
| 0 Foundation | Dec 22 to Jan 3 | Run the app on every laptop, sign in, and see the base components |
| 1 Films | Jan 4 to Jan 10 | Join with an invite, browse real films, and open a film page |
| 2 Log and review | Jan 11 to Jan 17 | Log a film, write a review, and see the Everyone score |
| 3 Import and people | Jan 18 to Jan 24 | Import a Letterboxd export, play the taste story, follow people, and see a home feed |
| 4 Beta ready | Jan 25 to Jan 31 | Hand the site to a stranger safely: report, block, delete, phone pass, legal pages |
| Beta opens | Feb 1 | First invited users |
| 5 and on | February | Fix what beta users hit, then roll out taste matching as ratings come in |

Sprint 0 is two weeks because it covers the holidays.

The public push is aimed at the weeks before the Oscars in March.

## After the beta opens

Taste matching and the Your taste score are in the `Backlog: taste rollout` milestone. We do not schedule them yet. The order is:

1. Run matching on real imports with nothing shown to users, and look at the numbers
2. Set the thresholds from those numbers
3. Turn on matches, the Your taste score, and the last two taste story slides

## Areas

Tickets carry one area label. People can work in any area, and these are the areas to choose from:

| Label | Covers |
|---|---|
| `frontend` | Pages, components, motion |
| `api` | Routes, sign-in, permissions |
| `data` | Database, import, TMDB |
| `matching` | Scores and taste matching |
| `infra` | Hosting, checks, tests, tracking |
| `growth` | Finding and talking to users |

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
- Did you run it on the preview link, on a phone-sized screen?
- Is there anything you do not understand? Ask. If you cannot follow it, the next person will not either.

## Definition of done

- Meets every "Done when" item on the ticket
- Works at 360px wide and on desktop
- Has loading, empty, and error states where the screen needs them
- Has tests for logic, and permission checks on the server
- Reviewed by one teammate and checked on the preview link

## Where things go

| Folder | What lives there |
|---|---|
| `app/` | Pages and API routes |
| `components/` | Shared UI |
| `lib/` | Logic: scores, import, TMDB. `lib/config.ts` holds every product number |
| `db/` | Schema, migrations, seed |
| `tests/e2e/` | Playwright tests. Unit tests sit next to the code as `name.test.ts` |
| `research/` | The MovieLens experiment |
| `design/` | `demo.html`, the visual reference |
| `docs/` | The brief, the sprint plan, and the ideas list |

Some folders do not exist yet. The first ticket that needs one creates it.

## Stuck?

Ask in the group chat after 30 minutes of being stuck. Say what you tried. Everyone here is learning, and asking early is faster than guessing.

## Using an AI assistant

Go ahead. `AGENTS.md` gives it the project rules, whichever assistant you use. You are still responsible for the code: read it, run it, and be able to explain it in review.

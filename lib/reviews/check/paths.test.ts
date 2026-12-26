import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// EVERY WAY A REVIEW CAN BECOME PUBLIC STARTS THE REVIEW CHECK (#372).
//
// A review becomes public when a log is added with words, when its words change, and when "private" or "only me"
// is taken off it. All of that is written by lib/logs/saved.ts and nowhere else, and each route that calls one of
// its writers calls checkAfterSaving (lib/reviews/check/run.ts) once the save succeeded.
//
// This file reads the code and fails when that stops being true: a new place that writes logs, a new writer, or
// a new route that saves and does not start the check. When it fails, start the check on the new path and then
// add the path here. app/api/v1/me/logs/review-check.test.ts walks each path against a database.

const ROOT = process.cwd();

/** Every file of the site's own code that is not a test, as a path from the top of the project. */
function codeFiles(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return codeFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const files = [...codeFiles("app"), ...codeFiles("lib")].map((path) => ({ path, code: readFileSync(join(ROOT, path), "utf8") }));
const having = (pattern: RegExp) => files.filter(({ code }) => pattern.test(code)).map(({ path }) => path).sort();

/** The functions of lib/logs/saved.ts that add or change a log's words, or who may read them. */
const WRITERS = ["addLog", "changeLog", "changeLogAndReview", "saveBatch"];

/** What the paths below save through, and what a person does to get there. */
const ROUTES_THAT_SAVE = {
  // A new log from the log window, and a first rating.
  "app/api/v1/me/logs/route.ts": ["addLog"],
  // An edit from the log window, a review written on a log that had none, and the "Only you can see this" box.
  "app/api/v1/me/logs/[id]/route.ts": ["changeLogAndReview"],
  // An import, "import more", a restore from a download, an import's undo, "Publish this review" on the review
  // screen and "Publish N reviews" on Your log.
  "app/api/v1/me/logs/batch/route.ts": ["saveBatch"],
};

describe("every way a review can become public", () => {
  it("is written by lib/logs/saved.ts: nothing else adds a log or changes one's words or who may read them", () => {
    expect(having(/\.insert\(logs\)/)).toEqual(["lib/logs/saved.ts"]);
    // An admin taking a review down is the one other change to a log, and it can only hide a review.
    expect(having(/\.update\(logs\)/)).toEqual(["lib/admin/saved.ts", "lib/logs/saved.ts"]);
    const admin = files.find(({ path }) => path === "lib/admin/saved.ts")?.code ?? "";
    expect([...admin.matchAll(/\.update\(logs\)\s*\.set\(\{([^}]*)\}\)/g)].map(([, set]) => set.trim())).toEqual(["reviewRemovedAt: sql`now()`"]);
  });

  it("goes through one of four writers: a new one that is exported has to be looked at here", () => {
    const saved = files.find(({ path }) => path === "lib/logs/saved.ts")?.code ?? "";
    const exported = [...saved.matchAll(/^export (?:async )?function (\w+)/gm)].map(([, name]) => name).sort();
    const READS_AND_RULES = ["brokenWindowRule", "changesReview", "countedRating", "countedRatings", "isReviewPublic", "listLogs", "logsOnPage", "removeLog", "withChange"];
    expect(exported).toEqual([...WRITERS, ...READS_AND_RULES].sort());
  });

  it("is saved by a route that starts the check for the person it saved for", () => {
    const callsAWriter = new RegExp(`\\b(?:${WRITERS.join("|")})\\(`);
    const callers = files.filter(({ path, code }) => path !== "lib/logs/saved.ts" && /from "@\/lib\/logs\/saved"/.test(code) && callsAWriter.test(code));
    expect(callers.map(({ path }) => path).sort()).toEqual(Object.keys(ROUTES_THAT_SAVE).sort());

    for (const { path, code } of callers) {
      for (const writer of ROUTES_THAT_SAVE[path as keyof typeof ROUTES_THAT_SAVE]) expect(code, `${path} calls ${writer}`).toContain(`${writer}(user.id,`);
      expect(code, `${path} starts the review check after it saves`).toContain("checkAfterSaving(user.id)");
    }
  });

  it("is asked about by nothing but the review check's own files and those routes", () => {
    expect(having(/\bcheckAfterSaving\(/).filter((path) => !path.startsWith("lib/reviews/check/"))).toEqual(Object.keys(ROUTES_THAT_SAVE).sort());
    // A visit asks about what a run did not get to.
    expect(having(/\bcheckOnVisit\(/).filter((path) => !path.startsWith("lib/reviews/check/"))).toEqual(["app/api/v1/me/logs/route.ts"]);
  });
});

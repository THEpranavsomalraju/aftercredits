import { readdir, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

// The pages a signed-out visitor is handed (#297) and the reads behind them must never learn who is asking.
// That is what keeps a signed-in reader's page out of a visitor's: the two are different pages, and this one has
// no way to know a reader. This test reads the code and fails when a file here starts to ask.
//
// It is the second proof. The first is in lib/people/public.test.ts, which counts every time a session is read
// while the visitor's reads run, and tests/account/public-profile.spec.ts, which opens one address both ways.

/** Anything that reads the request's sign-in, or a read that is made for one reader. */
const ASKS_WHO = /\bcookies\s*\(|requireUser|whoIsAsking|isSignedIn|getPersonFor\s*\(|personFor\s*\(|supabase|readerId|personCanBeReadBy|getReader|"use cache"|unstable_cache|revalidate/;

const READS = ["lib/people/public.ts"];

async function visitorFiles(): Promise<string[]> {
  const files = await readdir("app/visitor", { recursive: true });
  return files.filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file)).map((file) => `app/visitor/${file}`);
}

/** The code of a file without its comments, which may say what the code must never do. */
async function codeOf(file: string): Promise<string> {
  return (await readFile(file, "utf8")).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

describe("the pages for visitors who are not signed in", () => {
  it("are the layout, the home page, a person's page, their not-found and one list, and nothing else", async () => {
    expect((await visitorFiles()).sort()).toEqual([
      "app/visitor/home/page.tsx",
      "app/visitor/layout.tsx",
      "app/visitor/people/[username]/layout.tsx",
      "app/visitor/people/[username]/lists/[id]/page.tsx",
      "app/visitor/people/[username]/not-found.tsx",
      "app/visitor/people/[username]/page.tsx",
    ]);
  });

  it("never ask who is signed in, never use a read made for one reader, and keep nothing in a cache", async () => {
    for (const file of [...(await visitorFiles()), ...READS]) expect(await codeOf(file), file).not.toMatch(ASKS_WHO);
  });

  it("ask search engines not to list them", async () => {
    expect(await codeOf("app/visitor/layout.tsx")).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  });
});

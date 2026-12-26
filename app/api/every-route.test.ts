import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAdminPath } from "@/lib/admin/ids";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { countAgain } from "@/lib/limits";

// Every API route and every server action, found on disk and called by a visitor who is not signed in. A new one
// is covered from the day it is added: when it does not ask who is there first, a test here fails and names it.
//
// THIS PROVES TWO THINGS ONLY: a signed-out visitor is refused, and at an admin route so is anyone who is not an
// admin. It does not show that one signed-in person is kept from another's things. Each new route still needs its
// own test with two people, next to the route.

/** The routes a signed-out visitor may use, each with the reason. Think hard before you add one. */
const OPEN_ROUTES: Record<string, string> = {
  "app/auth/callback/route.ts GET": "It finishes the sign-in, so nobody is signed in yet.",
  "app/auth/recover/route.ts GET": "It finishes the sign-in from the link in a “forgot password” email, so nobody is signed in yet.",
  "app/auth/sign-out/route.ts POST": "It only signs out the person whose sign-in the request carries.",
  "app/api/v1/people/[username]/picture/route.ts GET":
    "A person’s public page shows their picture. It gives a visitor only what PERSON_IS_PUBLIC allows, and has a limit for each network address.",
};

/** The server actions a signed-out visitor may use, each with the reason. */
const OPEN_ACTIONS: Record<string, string> = {
  "app/join/actions.ts askForResetLink": "It is for a person who cannot sign in. It answers every email alike, and has a limit for each network address and each email.",
  "app/join/actions.ts submitEmailForm": "It is the sign-in.",
  "lib/import/taste-actions.ts lookUpReadFilms": "The one film lookup open to visitors, for /try. It has a limit for each network address.",
  "lib/preferences/actions.ts setHideScores": "It only sets a cookie in the browser that asks.",
};

/**
 * What to send each server action, and what it answers a signed-out visitor. Actions have no shared refusal, as
 * routes do, so a new action needs a line here. Send something valid: then only the sign-in check can refuse it.
 */
const ACTIONS: Record<string, { send: unknown[]; refusal: unknown }> = {
  "app/(app)/profile/account/actions.ts changePassword": {
    send: [{ message: "" }, formOf({ current: "the old password", password: "a new long password" })],
    refusal: { message: "Sign in first." },
  },
  "app/join/new-password/actions.ts setNewPassword": {
    send: [{ message: "" }, formOf({ password: "a new long password" })],
    refusal: { expired: true, message: "That link has expired or was already used. Ask for a new one." },
  },
  "lib/calls/actions.ts findUsualRatings": { send: [[{ filmId: "tmdb-1398", tmdbId: 1398 }]], refusal: null },
  "lib/home/seen-actions.ts relatedRowFor": { send: [1398], refusal: null },
  "lib/import/actions.ts matchImportedFilms": {
    send: [[{ title: "Stalker", year: 1979 }]],
    refusal: { ok: false, reason: "signed-out", message: "Sign in again to match your films." },
  },
  "lib/import/actions.ts searchFilmsToFix": {
    send: ["Stalker"],
    refusal: { ok: false, reason: "signed-out", message: "Sign in again to search." },
  },
  "lib/import/sources/imdb-actions.ts matchImdbFilms": {
    send: [[{ imdbId: "tt0079944", title: "Stalker", year: 1979 }]],
    refusal: { ok: false, reason: "signed-out", message: "Sign in again to match your films." },
  },
  "lib/logs/actions.ts checkLog": {
    send: [{ filmId: "tmdb-1398", rating: 4, text: "Quiet and kind." }],
    refusal: { ok: false, message: "Sign in again to save this." },
  },
  "lib/logs/actions.ts everyoneAfterSaving": {
    send: [1398],
    refusal: { everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0 },
  },
};

/** A form as a browser sends it to an action. */
function formOf(fields: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

const test = vi.hoisted(() => ({
  signedInAs: null as string | null,
  getDatabase: vi.fn(() => {
    throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
  }),
}));

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => true,
  getDatabase: test.getDatabase,
}));
// The admin routes wait for a real request before they do anything. A test has none.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    // The session as the password actions read it: one that began from an emailed link a moment ago, for an
    // account with a password, so that only the sign-in check can refuse them.
    const claims = test.signedInAs && {
      sub: test.signedInAs,
      email: "tess@example.com",
      amr: [{ method: "otp", timestamp: Math.floor(Date.now() / 1000) }],
      app_metadata: { providers: ["email"] },
    };
    return { auth: { getUser: async () => ({ data: { user }, error: null }), getClaims: async () => ({ data: claims ? { claims } : null, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
/** A likely value for each [name] in an address. Any other name gets an id. */
const ADDRESS_VALUES: Record<string, string> = { username: "mara", filmId: "tmdb-1398", tmdbId: "1398" };
const AN_ID = "00000000-0000-4000-8000-000000000001";

/** What a person's route answers, and what Next throws for notFound(), which it answers with a 404. */
const SIGN_IN_FIRST = { status: 401, body: '{"error":"Sign in first."}' };
const NO_SUCH_ROUTE = { thrown: "NEXT_HTTP_ERROR_FALLBACK;404" };

type Params = Record<string, string | string[]>;
type Handler = (request: NextRequest, context: { params: Promise<Params> }) => Promise<Response>;
type Action = (...sent: unknown[]) => Promise<unknown>;

/** Every code file in a folder and the folders inside it, without the tests. */
async function codeIn(folder: string): Promise<string[]> {
  const files = await readdir(folder, { recursive: true });
  return files.filter((file) => /\.[jt]sx?$/.test(file) && !/\.test\./.test(file)).map((file) => `${folder}/${file}`);
}

/** Everything a file exports, by name. */
const exportsOf = async (file: string) => Object.entries((await import(resolve(file))) as Record<string, unknown>);

/** "app/api/v1/lists/[id]/route.ts" as an address with a value in it, and the params Next would read from it. */
function addressOf(file: string): { path: string; params: Params } {
  const params: Params = {};
  const path = dirname(file)
    .replace(/^app/, "")
    // A folder in round brackets is not part of the address.
    .replace(/\/\([^/]+\)/g, "")
    .replace(/\[+(\.{3})?([^\]]+)\]+/g, (_, many: string | undefined, name: string) => {
      const value = ADDRESS_VALUES[name] ?? AN_ID;
      params[name] = many ? [value] : value;
      return value;
    });
  return { path, params };
}

const routeFiles = (await codeIn("app")).filter((file) => /^route\.[jt]sx?$/.test(basename(file))).sort();
const handlers: { name: string; file: string; method: string; handler: Handler }[] = [];
for (const file of routeFiles) {
  for (const [method, handler] of await exportsOf(file)) {
    if (METHODS.includes(method)) handlers.push({ name: `${file} ${method}`, file, method, handler: handler as Handler });
  }
}

const actionFiles: string[] = [];
/** Files with an action inside another function. Nothing outside the file can call one, so no test here could. */
const hiddenActions: string[] = [];
for (const file of (await Promise.all(["app", "lib", "components"].map(codeIn))).flat().sort()) {
  const source = await readFile(file, "utf8");
  if (/^(\s|\/\/.*|\/\*[\s\S]*?\*\/)*["']use server["']/.test(source)) actionFiles.push(file);
  else if (/(^|[{;])\s*["']use server["']/m.test(source)) hiddenActions.push(file);
}
const actions: { name: string; file: string; action: Action }[] = [];
for (const file of actionFiles) {
  for (const [name, action] of await exportsOf(file)) {
    if (typeof action === "function") actions.push({ name: `${file} ${name}`, file, action: action as Action });
  }
}

const closedHandlers = handlers.filter(({ name }) => !(name in OPEN_ROUTES));
const adminHandlers = closedHandlers.filter(({ file }) => isAdminPath(addressOf(file).path));
const closedActions = actions.filter(({ name }) => !(name in OPEN_ACTIONS));

/** Calls a route the way Next does, and gives its answer or what it threw. */
async function answerOf({ file, method, handler }: (typeof handlers)[number]) {
  const { path, params } = addressOf(file);
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    // The browser says it is Tess. Only the sign-in may say who is asking.
    headers: { [SIGNED_IN_AS_HEADER]: TESS },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify({ userId: TESS }),
  });
  try {
    const response = await handler(request, { params: Promise.resolve(params) });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    return { thrown: (error as { digest?: string }).digest ?? String(error) };
  }
}

const fetched = vi.fn(async () => new Response(null, { status: 404 }));

function expectNothingHappened(name: string) {
  expect(test.getDatabase, `${name} went to the database before it refused`).not.toHaveBeenCalled();
  expect(fetched, `${name} asked another site before it refused`).not.toHaveBeenCalled();
}

beforeEach(() => {
  test.signedInAs = null;
  test.getDatabase.mockClear();
  fetched.mockClear();
  countAgain();
  // The database that does not answer is written to the log many times here. It is what these tests expect.
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("ADMIN_USER_IDS", ADA);
  vi.stubEnv("TMDB_READ_TOKEN", "a-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what was found on disk", () => {
  // With nothing found there would be nothing to test, and every test below would pass.
  it("is every route file, and each one answers at least one method", () => {
    expect(routeFiles.length).toBeGreaterThan(20);
    expect(adminHandlers.length).toBeGreaterThan(2);
    expect(routeFiles.filter((file) => !handlers.some((found) => found.file === file))).toEqual([]);
  });

  it("is every file of server actions, and each one has at least one action", () => {
    expect(actionFiles.length).toBeGreaterThan(5);
    expect(actionFiles.filter((file) => !actions.some((found) => found.file === file))).toEqual([]);
  });

  it("has no server action inside another function, where no test can call it", () => {
    expect(hiddenActions, "Move these actions to a file that starts with \"use server\"").toEqual([]);
  });

  it("still has everything that the lists above name", () => {
    const found = [...handlers, ...actions].map(({ name }) => name);
    const listed = [OPEN_ROUTES, OPEN_ACTIONS, ACTIONS].flatMap((list) => Object.keys(list));
    expect(listed.filter((name) => !found.includes(name)), "Take these out of the lists: they are gone").toEqual([]);
  });
});

// A loop and not it.each, which cuts a long name short: the name has to say which file and which method.
describe("every route", () => {
  for (const route of closedHandlers) {
    it(`${route.name} refuses a signed-out visitor, before anything else`, async () => {
      const refusal = adminHandlers.includes(route) ? NO_SUCH_ROUTE : SIGN_IN_FIRST;
      expect(await answerOf(route), `${route.name} did not refuse a signed-out visitor`).toEqual(refusal);
      expectNothingHappened(route.name);
    });

    // The same request from someone who may make it. Without this, a route that refuses everyone, or an address
    // it cannot read, would look like a working check.
    it(`${route.name} lets a signed-in admin past the check`, async () => {
      test.signedInAs = ADA;
      const answer = await answerOf(route);
      expect(answer).not.toEqual(SIGN_IN_FIRST);
      expect(answer).not.toEqual(NO_SUCH_ROUTE);
    });
  }

  for (const route of adminHandlers) {
    it(`${route.name} refuses a signed-in person who is not an admin`, async () => {
      test.signedInAs = TESS;
      expect(await answerOf(route), `${route.name} did not refuse a person who is not an admin`).toEqual(NO_SUCH_ROUTE);
      expectNothingHappened(route.name);
    });
  }
});

describe("every server action", () => {
  for (const { name, action } of closedActions) {
    it(`${name} refuses a signed-out visitor, before anything else`, async () => {
      expect(Object.keys(ACTIONS), `${name} is new: add what it takes and how it refuses to ACTIONS`).toContain(name);
      const { send, refusal } = ACTIONS[name];
      expect(await action(...send), `${name} did not refuse a signed-out visitor`).toEqual(refusal);
      expectNothingHappened(name);
    });

    // This shows that what is sent above is valid, and that the two stand-ins see it when an action does its work.
    it(`${name} goes to work for a signed-in person`, async () => {
      test.signedInAs = TESS;
      // How it ends does not matter here: there is no database to answer it.
      await action(...(ACTIONS[name]?.send ?? [])).catch(() => {});
      expect(test.getDatabase.mock.calls.length + fetched.mock.calls.length, `${name} did nothing with what it was sent`).toBeGreaterThan(0);
    });
  }
});

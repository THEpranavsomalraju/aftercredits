import { supabaseConfigured } from "@/lib/supabase/env";
import { profileAnswerSchema, profileDetailsSchema, type ProfileDetails } from "./details";
import { createProfileStore, type ProfileStore } from "./store";
import { USERNAME_REASONS } from "./username";

/** What a screen knows about the signed-in person's own profile. */
export type MyProfile =
  /** Not known yet. Say neither "no username" nor a name. */
  | { status: "loading" }
  /** The server could not say. This is not the same as having no profile, so nobody is sent to the welcome step for it. */
  | { status: "failed" }
  | {
      status: "ready";
      /** "account" is the database. "browser" is this browser, on a copy of the site with no database. */
      keptIn: "account" | "browser";
      /** Null until the person has a username. */
      details: ProfileDetails | null;
    };

/** What came of a save: the profile as it was saved, or why it was refused, in words for the person. */
export type SaveResult =
  | { ok: true; details: ProfileDetails }
  /** `taken` is true when another username would solve it. */
  | { ok: false; reason: string; taken: boolean };

const LOADING: MyProfile = { status: "loading" };
const FAILED: MyProfile = { status: "failed" };

const PROFILE_ROUTE = "/api/v1/me/profile";
const NO_ANSWER = "We did not hear back from the site, so this may not be saved. Check your connection and try again.";

/**
 * The person's own profile, shared by every screen. The server says where profiles live, and this follows it:
 * the database when there is one, and otherwise this browser.
 *
 * Where there is a database, a profile this browser kept from before is left alone: never shown, never offered and
 * never deleted. It does not say whose it is, and more than one person can sign in on the same browser.
 *
 * It asks when the first screen starts listening, and forgets when the last one stops. So a person who signs
 * in on the same open page after someone else never sees that person's name.
 */
export function createMyProfile(inThisBrowser: ProfileStore = createProfileStore(), hasSignIn: boolean = supabaseConfigured) {
  const listeners = new Set<() => void>();
  let current: MyProfile = LOADING;
  // Goes up with each load, so an answer that comes back after a newer question is ignored.
  let asked = 0;

  function set(next: MyProfile) {
    current = next;
    for (const listener of listeners) listener();
  }

  const inBrowser = (): MyProfile => ({ status: "ready", keptIn: "browser", details: inThisBrowser.read() });

  async function load(): Promise<void> {
    // A laptop with no sign-in keys has no accounts, so there is nobody to ask about.
    if (!hasSignIn) return set(inBrowser());

    const question = ++asked;
    set(LOADING);
    const answer = await ask("GET", PROFILE_ROUTE);
    if (question !== asked) return;

    if (!answer.ok) set(FAILED);
    else if (answer.keptIn === "browser") set(inBrowser());
    else set({ status: "ready", keptIn: "account", details: answer.profile });
  }

  /** Sends a write to the server and shows what it saved. Nothing changes on screen when it was refused. */
  async function write(method: "PUT" | "POST", route: string, body?: ProfileDetails): Promise<SaveResult> {
    const answer = await ask(method, route, body);
    if (!answer.ok) return { ok: false, reason: answer.reason, taken: answer.reason === USERNAME_REASONS.taken };
    if (answer.keptIn === "browser" || !answer.profile) return { ok: false, reason: NO_ANSWER, taken: false };

    // Nobody is listening when the person left the page meanwhile. The next screen asks the server again.
    if (listeners.size > 0) {
      asked++;
      set({ status: "ready", keptIn: "account", details: answer.profile });
    }
    return { ok: true, details: answer.profile };
  }

  /** Checks what was typed and saves it. Nothing is saved when a rule is broken or the username is taken. */
  async function save(typed: unknown): Promise<SaveResult> {
    const checked = profileDetailsSchema.safeParse(typed);
    if (!checked.success) return { ok: false, reason: checked.error.issues[0].message, taken: false };

    if (current.status === "ready" && current.keptIn === "browser") {
      inThisBrowser.write(checked.data);
      return { ok: true, details: checked.data };
    }
    return write("PUT", PROFILE_ROUTE, checked.data);
  }

  /** "Do this later": the server gives the person a random username. Only for a profile kept in the account. */
  const skip = () => write("POST", `${PROFILE_ROUTE}/skip`);

  // Another tab, or `save` above, changed the profile this browser keeps.
  function onBrowserChange() {
    if (current.status === "ready" && current.keptIn === "browser") set(inBrowser());
  }

  let stopWatching = () => {};

  function subscribe(onChange: () => void): () => void {
    listeners.add(onChange);
    if (listeners.size === 1) {
      stopWatching = inThisBrowser.subscribe(onBrowserChange);
      void load();
    }
    return () => {
      listeners.delete(onChange);
      if (listeners.size > 0) return;
      stopWatching();
      asked++;
      current = LOADING;
    };
  }

  return { read: () => current, subscribe, load, save, skip };
}

export type MyProfileSource = ReturnType<typeof createMyProfile>;

/** The one every screen uses. */
export const myProfile: MyProfileSource = createMyProfile();

type Answer =
  | { ok: false; reason: string }
  | { ok: true; keptIn: "browser" }
  | { ok: true; keptIn: "account"; profile: ProfileDetails | null };

/** Sends one request and checks the answer. Never throws: a lost connection or an answer that makes no sense is a refusal. */
async function ask(method: "GET" | "PUT" | "POST", route: string, body?: ProfileDetails): Promise<Answer> {
  try {
    const response = await fetch(route, {
      method,
      ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const answer: unknown = await response.json();
    if (response.ok) return { ok: true, ...profileAnswerSchema.parse(answer) };
    const reason = (answer as { error?: unknown } | null)?.error;
    return { ok: false, reason: typeof reason === "string" ? reason : NO_ANSWER };
  } catch {
    return { ok: false, reason: NO_ANSWER };
  }
}

"use client";

import { useSyncExternalStore } from "react";
import { supabaseConfigured } from "@/lib/supabase/env";
import { profileAnswerSchema, profileDetailsSchema, type ProfileAnswer, type ProfileDetails } from "./details";
import { createProfileStore } from "./store";
import { USERNAME_REASONS } from "./username";

/** What a screen knows about the signed-in person's own profile. */
type MyProfile = {
  /** "failed" is when the server could not say. That is not the same as having no profile. */
  status: "loading" | "failed" | "ready";
  /** "account" is the database. "browser" is this browser, on a copy of the site with no database. Null until ready. */
  keptIn: "account" | "browser" | null;
  /** Null until the person has a username, and until ready. */
  details: ProfileDetails | null;
  /** The name of their profile picture (lib/profile/picture-wire.ts). Null when they have none, and until ready. */
  picture: string | null;
};

/** What came of a save: the profile as it was saved, or why it was refused, in words for the person. */
export type SaveResult =
  | { ok: true; details: ProfileDetails }
  /** `taken` is true when another username would solve it. */
  | { ok: false; reason: string; taken: boolean };

const LOADING: MyProfile = { status: "loading", keptIn: null, details: null, picture: null };
const FAILED: MyProfile = { status: "failed", keptIn: null, details: null, picture: null };

const PROFILE_ROUTE = "/api/v1/me/profile";
const NO_ANSWER = "The site didn’t answer, so this may not be saved. Check your connection and try again.";

/**
 * The person's own profile, shared by every screen. The server says where profiles live: in the database, or in
 * this browser where there is none. With a database, a copy this browser kept from before is never shown or deleted,
 * because it may be someone else's.
 *
 * It is forgotten when the last screen stops listening, so the next person to sign in never sees it.
 */
export function createMyProfile(hasSignIn: boolean = supabaseConfigured) {
  const inThisBrowser = createProfileStore();
  const listeners = new Set<() => void>();
  let current = LOADING;
  // Goes up with each question, so an answer that comes back after a newer one is ignored.
  let asked = 0;
  let stopWatching = () => {};

  function show(next: MyProfile) {
    current = next;
    for (const listener of listeners) listener();
  }

  const showBrowserCopy = () => show({ status: "ready", keptIn: "browser", details: inThisBrowser.read(), picture: null });

  async function load(): Promise<void> {
    // A laptop with no sign-in keys has no accounts, so there is nobody to ask about.
    if (!hasSignIn) return showBrowserCopy();

    const question = ++asked;
    show(LOADING);
    const answer = await ask("GET", PROFILE_ROUTE);
    if (question !== asked) return;

    if (!answer.ok) show(FAILED);
    else if (answer.keptIn === "browser") showBrowserCopy();
    else show({ status: "ready", keptIn: "account", details: answer.profile, picture: answer.picture });
  }

  /** Sends a write to the server and shows what it saved. Nothing changes on screen when it was refused. */
  async function write(method: "PUT" | "POST", route: string, body?: ProfileDetails): Promise<SaveResult> {
    const answer = await ask(method, route, body);
    if (!answer.ok || answer.keptIn === "browser" || !answer.profile) {
      const reason = answer.ok ? NO_ANSWER : answer.reason;
      return { ok: false, reason, taken: reason === USERNAME_REASONS.taken };
    }
    // Nobody is listening when the person left the page meanwhile. The next screen asks the server again.
    if (listeners.size > 0) {
      asked++;
      show({ status: "ready", keptIn: "account", details: answer.profile, picture: answer.picture });
    }
    return { ok: true, details: answer.profile };
  }

  /** Checks what was typed and saves it, or says why not. */
  async function save(typed: unknown): Promise<SaveResult> {
    const checked = profileDetailsSchema.safeParse(typed);
    if (!checked.success) return { ok: false, reason: checked.error.issues[0].message, taken: false };
    if (current.keptIn !== "browser") return write("PUT", PROFILE_ROUTE, checked.data);

    inThisBrowser.write(checked.data);
    return { ok: true, details: checked.data };
  }

  /** "Do this later": the server gives the person a random username. Only for a profile kept in the account. */
  const skip = () => write("POST", `${PROFILE_ROUTE}/skip`);

  /**
   * Shows the picture the account now has, after it was saved or removed (lib/profile/picture-account.ts), on
   * every screen that draws the person. Only for a profile kept in the account that has been read.
   */
  function showPicture(picture: string | null) {
    if (current.status === "ready" && current.keptIn === "account") show({ ...current, picture });
  }

  function subscribe(onChange: () => void): () => void {
    listeners.add(onChange);
    if (listeners.size === 1) {
      // Another tab, or `save` above, changed the profile this browser keeps.
      stopWatching = inThisBrowser.subscribe(() => current.keptIn === "browser" && showBrowserCopy());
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

  return { read: () => current, subscribe, load, save, skip, showPicture };
}

type Answer = { ok: false; reason: string } | ({ ok: true } & ProfileAnswer);

/** Sends one request and checks the answer. Never throws: a lost connection or an answer that makes no sense is a refusal. */
async function ask(method: "GET" | "PUT" | "POST", route: string, body?: ProfileDetails): Promise<Answer> {
  try {
    const response = await fetch(route, {
      method,
      ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const answer = await response.json();
    if (response.ok) return { ok: true, ...profileAnswerSchema.parse(answer) };
    return { ok: false, reason: typeof answer?.error === "string" ? answer.error : NO_ANSWER };
  } catch {
    return { ok: false, reason: NO_ANSWER };
  }
}

/** The one every screen shares. */
const myProfile = createMyProfile();

/** The person's own profile, kept in step across every component on the page. */
export function useMyProfile() {
  const profile = useSyncExternalStore(myProfile.subscribe, myProfile.read, () => LOADING);
  return {
    ...profile,
    /** True for someone whose account has no username yet. They finish the welcome step before anything else. */
    needsUsername: profile.keptIn === "account" && profile.details === null,
    save: myProfile.save,
    skip: myProfile.skip,
    /** Shows a picture that was just saved, or none after it was removed. */
    showPicture: myProfile.showPicture,
    /** Asks the server again after "failed". */
    retry: myProfile.load,
  };
}

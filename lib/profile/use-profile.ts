"use client";

import { useSyncExternalStore } from "react";
import { myProfile, type MyProfile, type MyProfileSource } from "./my-profile";

const LOADING: MyProfile = { status: "loading" };

/** The person's own username, name and about line, kept in step across every component on the page. */
export function useMyProfile(source: MyProfileSource = myProfile) {
  const profile = useSyncExternalStore(source.subscribe, source.read, () => LOADING);
  const details = profile.status === "ready" ? profile.details : null;

  return {
    /** "loading" until the profile has been read, then "ready", or "failed" when the server could not say. */
    status: profile.status,
    /** Null until a profile is set up, and while it is loading or failed. */
    details,
    /** Where it lives, or null while that is not known. */
    keptIn: profile.status === "ready" ? profile.keptIn : null,
    /** True for someone whose account has no username yet. They finish the welcome step before anything else. */
    needsUsername: profile.status === "ready" && profile.keptIn === "account" && details === null,
    /** Checks what was typed and saves it, or says why not. */
    save: source.save,
    /** Gives the person a random username, or says why not. */
    skip: source.skip,
    /** Asks the server again after "failed". */
    retry: source.load,
    /** What this browser kept from before profiles were saved in the account, to fill in the form with. */
    readBrowserCopy: source.readBrowserCopy,
  };
}

import { describe, expect, it } from "vitest";
import { importPlace, type ImportPlaceFacts } from "./place";

const facts = (over: Partial<ImportPlaceFacts>): ImportPlaceFacts => ({ recorded: false, ownLogs: 0, accountLogFromImport: false, undoable: false, ...over });

describe("where the profile puts importing", () => {
  it("is first, and only first, for a person with no films", () => {
    expect(importPlace(facts({}))).toEqual({ first: true, last: false });
  });

  it("is first for a person with films who has never imported", () => {
    expect(importPlace(facts({ ownLogs: 40 }))).toEqual({ first: true, last: false });
  });

  it("is last, and only last, once the account has an import on record", () => {
    expect(importPlace(facts({ recorded: true, ownLogs: 40, undoable: true }))).toEqual({ first: false, last: true });
    // Undone, or made in another browser: there is nothing to undo here, and it is still last.
    expect(importPlace(facts({ recorded: true, ownLogs: 40 }))).toEqual({ first: false, last: true });
  });

  it("is first again for a person whose import left them no films", () => {
    expect(importPlace(facts({ recorded: true }))).toEqual({ first: true, last: false });
  });

  it("does not take the browser's word over the account's", () => {
    // This browser remembers an import, and the account has none: the person has not imported.
    expect(importPlace(facts({ recorded: false, ownLogs: 40, undoable: true })).first).toBe(true);
  });

  it("keeps the undo within reach while there is an import to undo", () => {
    expect(importPlace(facts({ recorded: false, ownLogs: 40, undoable: true })).last).toBe(true);
    expect(importPlace(facts({ recorded: true, undoable: true }))).toEqual({ first: true, last: true });
  });

  it("goes by a log the account read back, when the page was drawn before the import", () => {
    expect(importPlace(facts({ recorded: false, ownLogs: 40, accountLogFromImport: true }))).toEqual({ first: false, last: true });
  });

  it("goes by the browser's record where the account cannot say", () => {
    expect(importPlace(facts({ recorded: null, ownLogs: 40, undoable: true }))).toEqual({ first: false, last: true });
    expect(importPlace(facts({ recorded: null, ownLogs: 40 }))).toEqual({ first: true, last: false });
  });
});

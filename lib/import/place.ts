// Where the profile puts what it says about importing: first for a person who has not imported or has no
// films, and last once an import is on record.

export type ImportPlaceFacts = {
  /** Whether the account has a record of an import (getMyImportRecorded in lib/import/recorded.ts). Null when it cannot say. */
  recorded: boolean | null;
  /** How many logs of their own the person has. The made-up log a laptop shows does not count. */
  ownLogs: number;
  /** True when a log read from the account came from an import. Always false where the browser keeps the log. */
  accountLogFromImport: boolean;
  /** True when this browser's record of imports has one that can still be undone (latestWholeImport in lib/import/whole.ts). */
  undoable: boolean;
};

export type ImportPlace = {
  /** The invitation to import is the first thing under the person's name. */
  first: boolean;
  /** "Undo this import" and "Import more" are at the very bottom of the profile. */
  last: boolean;
};

/**
 * Decides both places at once, so the two never disagree.
 *
 * Whether the person has imported is the account's to say. The browser's own record only decides where the
 * account cannot: on a copy of the site with no database, or when the database did not answer.
 *
 * The line at the bottom also stays for as long as there is an import to undo, whatever else is true. Otherwise
 * an import that added only to Want to watch could not be undone from the profile.
 */
export function importPlace({ recorded, ownLogs, accountLogFromImport, undoable }: ImportPlaceFacts): ImportPlace {
  const imported = accountLogFromImport || (recorded ?? undoable);
  const first = ownLogs === 0 || !imported;
  return { first, last: !first || undoable };
}

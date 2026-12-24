"use client";

import { useSyncExternalStore } from "react";
import { fillDetails, type FilmDetailsAnswer } from "./details";
import { addBill, editLine, findBill, moveBill, moveBillBy, removeBill, swapFilms, type DoubleBill, type PairedFilm } from "./model";
import { doubleBillsStore, NO_BILLS, type DoubleBillsStore } from "./store";

/** A person's double bills, kept in step across every component and every tab. */
export function useDoubleBills(store: DoubleBillsStore = doubleBillsStore) {
  const bills = useSyncExternalStore(store.subscribe, store.read, () => NO_BILLS);
  // Not until they have been read: from the person's account, or from this browser once it is known who is signed in.
  const ready = useSyncExternalStore(store.subscribe, store.isReady, () => false);

  /** Runs one of the model's functions on the bills as they are now, and keeps the result if anything changed. */
  function change(apply: (bills: DoubleBill[]) => DoubleBill[]): DoubleBill[] {
    const before = store.read();
    const after = apply(before);
    if (after !== before) store.write(after);
    return after;
  }

  return {
    bills,
    /** False until the bills have been read. */
    ready,
    /** Programmes a bill. Returns its id, or null when no bill was made. */
    add(first: PairedFilm, second: PairedFilm, line: string): string | null {
      const id = crypto.randomUUID();
      const after = change((all) => addBill(all, { id, first, second, line }, new Date().toISOString()));
      return findBill(after, id) ? id : null;
    },
    editLine: (billId: string, line: string) => void change((all) => editLine(all, billId, line)),
    swap: (billId: string) => void change((all) => swapFilms(all, billId)),
    remove: (billId: string) => void change((all) => removeBill(all, billId)),
    /** Keeps the director and running time found for the films that were asked for, with every bill that shows one of them. */
    fillDetails: (tmdbIds: number[], answer: FilmDetailsAnswer) => void change((all) => fillDetails(all, tmdbIds, answer)),
    /** Moves a bill to a position, counting from 0. */
    move: (billId: string, position: number) => void change((all) => moveBill(all, billId, position)),
    /** Moves a bill one place earlier (-1) or later (1). */
    moveBy: (billId: string, places: -1 | 1) => void change((all) => moveBillBy(all, billId, places)),
  };
}

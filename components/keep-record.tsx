"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { keepRecord } from "@/lib/calls/keep";
import { NO_LOGS, type MyLog } from "@/lib/logs/mine";
import { logStore } from "@/lib/logs/store";

/**
 * Keeps the person's record in step with their log (see bringRecordUpToDate in lib/calls/keep.ts).
 * Whenever their own logs change, by the log window, a file, or another tab, open calls on films
 * that now have a rating are settled, and the site's guess is kept beside a rating made here.
 *
 * It draws nothing. The stand-in logs are not the person's own, so they change nothing.
 */
export function KeepRecord() {
  const logs = useSyncExternalStore(logStore.subscribe, logStore.read, () => NO_LOGS);
  const ready = useSyncExternalStore(logStore.subscribe, logStore.isReady, () => false);
  // A log on its way to the account may yet be taken back, so the record waits until the account has it.
  const saving = useSyncExternalStore(logStore.subscribe, logStore.isSaving, () => false);
  // Whose account the logs are from. It changes when another person signs in on this browser.
  const person = useSyncExternalStore(logStore.subscribe, logStore.person, () => null);
  // The logs as they were the last time this ran. Null until they have been read once.
  const before = useRef<MyLog[] | null>(null);
  const whose = useRef<string | null>(null);

  useEffect(() => {
    if (!ready) {
      // Whatever is read next is a first read again, whoever it belongs to.
      before.current = null;
      return;
    }
    // Another person's logs are a first read too. They are never set against the logs of the person before,
    // or every film the two do not share would count as rated just now.
    if (person !== whose.current) before.current = null;
    whose.current = person;
    if (saving) return;
    // The first time, the logs were only read, not changed: calls are settled and no guess is kept.
    void keepRecord(before.current ?? logs, logs, new Date().toISOString());
    before.current = logs;
  }, [logs, ready, saving, person]);

  return null;
}

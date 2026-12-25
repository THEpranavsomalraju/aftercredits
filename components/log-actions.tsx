"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { LogWindow } from "@/components/log-film";
import { MoreMenu } from "@/components/more-menu";
import { formatFullDate } from "@/lib/format";
import type { MyLog } from "@/lib/logs/mine";
import { logStore } from "@/lib/logs/store";

type LogActionsProps = {
  /** One of the person's own logs. */
  log: MyLog;
  /** Runs once a change to the log is kept, with the log as it is kept. */
  onEdited?: (log: MyLog) => void;
  /** Runs as the delete is sent, before the log is gone: a screen that is about this one log can get ready to leave. */
  onDeleteSent?: () => void;
  /**
   * Runs once the account says the log is gone. Left out where the log is a row among others: the keyboard then
   * moves to the row beside it.
   */
  onDeleted?: () => void;
};

/**
 * The menu of things done rarely to one of the person's own logs (#364): change it, or delete it. "Edit log"
 * opens the log window filled with what the log says, and "Delete log" asks first and says what goes.
 *
 * Both wait for the account before anything else happens. Only then is the server asked for the page again, so
 * what it drew from the person's logs (the reviews on a film's page, "Me on film") is drawn from what is left.
 */
export function LogActions({ log, onEdited, onDeleteSent, onDeleted }: LogActionsProps) {
  const router = useRouter();
  const holder = useRef<HTMLSpanElement>(null);
  const moveKeyboard = useRef<(() => void) | null>(null);
  // The window that is open, and how many times each has been opened: each opening starts from what the log says
  // now. Neither window is in the page until it is first asked for.
  const [asking, setAsking] = useState<{ what: "edit" | "delete" | null; edit: number; delete: number }>({ what: null, edit: 0, delete: 0 });
  const close = () => setAsking((now) => ({ ...now, what: null }));
  const ask = (what: "edit" | "delete") => setAsking((now) => ({ ...now, what, [what]: now[what] + 1 }));
  const watched = log.watchedOn ? `, watched ${formatFullDate(log.watchedOn)}` : "";

  return (
    <span ref={holder} data-log-actions={log.id} className="inline-flex">
      <MoreMenu
        label={`More: your log of ${log.film.title}${watched}`}
        align="end"
        small
        items={[
          { label: "Edit log", onSelect: () => ask("edit") },
          { label: "Delete log", onSelect: () => ask("delete") },
        ]}
      />
      {asking.edit > 0 && (
        <LogWindow
          key={asking.edit}
          open={asking.what === "edit"}
          editing={log}
          onClose={close}
          onSaved={(saved) => {
            router.refresh();
            onEdited?.(saved);
            // A new watch date can move the row to another month, and the button the window opened from goes
            // with the old row. The keyboard then goes to the row's button where it is now.
            requestAnimationFrame(() => {
              if (document.activeElement && document.activeElement !== document.body) return;
              document.querySelector<HTMLElement>(`[data-log-actions="${CSS.escape(log.id)}"] button`)?.focus();
            });
          }}
        />
      )}
      {asking.delete > 0 && (
        <DeleteLogWindow
          key={asking.delete}
          open={asking.what === "delete"}
          log={log}
          onClose={close}
          onSent={() => {
            // Worked out now, while the row is still in the page.
            moveKeyboard.current = onDeleted ? null : whereTheKeyboardGoes(holder.current);
            onDeleteSent?.();
          }}
          onDeleted={() => {
            router.refresh();
            if (onDeleted) onDeleted();
            // Once the row is gone from the page.
            else requestAnimationFrame(() => moveKeyboard.current?.());
          }}
        />
      )}
    </span>
  );
}

/**
 * Where the keyboard goes once this log's row is gone, worked out while the row is still there: the menu of the
 * log after it on the page, or of the one before, or else the heading of the nearest part of the page that is
 * still there.
 */
function whereTheKeyboardGoes(holder: HTMLElement | null): () => void {
  const menus = [...document.querySelectorAll<HTMLElement>("[data-log-actions] > span > button")];
  const at = menus.findIndex((button) => holder?.contains(button));
  const beside = at < 0 ? [] : [menus[at + 1], menus[at - 1]];
  const parts: Element[] = [];
  for (let part = holder?.closest("section, main"); part; part = part.parentElement?.closest("section, main")) parts.push(part);

  return () => {
    const menu = beside.find((button) => button?.isConnected);
    if (menu) return menu.focus();
    const heading = parts.find((part) => part.isConnected)?.querySelector<HTMLElement>("h1, h2, h3");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  };
}

type DeleteLogWindowProps = {
  open: boolean;
  log: MyLog;
  onClose: () => void;
  onSent?: () => void;
  onDeleted: () => void;
};

/**
 * Asks before one log is deleted, and says what goes: the log, and what was written on it when anything was.
 * The log stays where it is until the account says it is gone, so a delete that fails leaves it as it was.
 */
function DeleteLogWindow({ open, log, onClose, onSent, onDeleted }: DeleteLogWindowProps) {
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const written = log.text.trim() !== "";

  async function remove() {
    if (sending) return;
    setSending(true);
    setFailed(null);
    onSent?.();
    const removed = await logStore.remove(log.id);
    if (removed.ok) return onDeleted();
    setSending(false);
    setFailed(removed.reason);
  }

  return (
    <Dialog open={open} onClose={onClose} title="Delete this log?" small>
      <p className="text-soft [overflow-wrap:anywhere]">
        Your log of {log.film.title}
        {log.watchedOn && <> on {formatFullDate(log.watchedOn)}</>}
        {written && " and your review of it"} will be gone.
      </p>
      {failed && (
        <p role="alert" className="mt-3 text-sm">
          {failed}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button onClick={() => void remove()} disabled={sending}>
          {sending ? "Deleting" : "Delete log"}
        </Button>
        <Button variant="quiet" onClick={onClose} disabled={sending}>
          Cancel
        </Button>
      </div>
    </Dialog>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { ListDetailsWindow } from "@/components/list-details-window";
import { ListFilms } from "@/components/list-films";
import { formatCount, formatFilmCount } from "@/lib/format";
import { findList, listIdSchema, watchedCount, type FilmList } from "@/lib/lists/model";
import { useLists } from "@/lib/lists/use-lists";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { loggedFilmIds } from "@/lib/logs/view";

const pageClass = "mx-auto w-full max-w-[760px] px-4 pt-7 pb-16";
const quietLink =
  "rounded-xs text-soft underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:text-ink";

type ListScreenProps = {
  /** The id from the address. It can be anything, so it is checked before it is used. */
  listId: string;
  /** What the server knows around the person's logs: see getLogSurroundings. */
  around: LogSurroundings;
};

/**
 * One of the person's own lists. The lists are kept in the browser, so this
 * screen draws gray boxes until they have been read, and a short explanation
 * when this browser has no list with this id.
 */
export function ListScreen({ listId, around }: ListScreenProps) {
  const { lists, ready: listsReady, remove } = useLists();
  // Which films are watched comes from the person's own log, kept in the browser like the lists.
  const { logs, ready: logsReady, catalogue } = useLogsAround(around);
  const logged = useMemo(() => loggedFilmIds(logs, catalogue), [logs, catalogue]);
  const ready = listsReady && logsReady;
  const router = useRouter();
  // Set once the person deletes the list, so the moment before the profile opens does not say the list is missing.
  const [deleted, setDeleted] = useState(false);

  if (!ready) return <ListLoading />;

  if (deleted) {
    return (
      <main className={pageClass}>
        <p role="status" className="text-soft">
          List deleted.
        </p>
      </main>
    );
  }

  const list = listIdSchema.safeParse(listId).success ? findList(lists, listId) : undefined;
  if (!list) return <ListMissing />;

  return (
    <ListFound
      list={list}
      loggedFilmIds={logged}
      onDelete={() => {
        setDeleted(true);
        remove(list.id);
        router.replace("/profile");
      }}
    />
  );
}

type ListFoundProps = { list: FilmList; loggedFilmIds: ReadonlySet<string>; onDelete: () => void };

function ListFound({ list, loggedFilmIds, onDelete }: ListFoundProps) {
  const { edit } = useLists();
  const [editing, setEditing] = useState(false);
  // Counts how many times the edit window has been opened. Each opening starts from the list as it is.
  const [editOpening, setEditOpening] = useState(0);
  // The confirm window is only built once it has been asked for.
  const [askedToDelete, setAskedToDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const count = list.entries.length;
  const watched = watchedCount(list, loggedFilmIds);

  return (
    <main className={pageClass}>
      <p className="text-sm">
        <Link href="/profile" className={`${quietLink} tap-room`}>
          Your profile
        </Link>
      </p>

      <h1 className="mt-3 text-4xl leading-tight font-bold tracking-tight text-balance [overflow-wrap:anywhere]">
        {list.name}
      </h1>
      {list.description && (
        <p className="mt-2.5 max-w-[62ch] text-[17px] text-pretty whitespace-pre-line [overflow-wrap:anywhere]">
          {list.description}
        </p>
      )}
      <p className="mt-2.5 text-soft tabular-nums">
        {count === 0 ? "No films yet" : formatFilmCount(count)}
        {list.ranked && ", ranked"}
        {/* A quiet fact, shown only once there is something to say. */}
        {watched > 0 && (
          <span className="before:mx-2.5 before:content-['·']">
            {formatCount(watched)} of {formatCount(count)} watched
          </span>
        )}
      </p>

      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          variant="quiet"
          onClick={() => {
            setEditOpening(editOpening + 1);
            setEditing(true);
          }}
        >
          Edit list
        </Button>
        <Button
          variant="outlined"
          onClick={() => {
            setAskedToDelete(true);
            setDeleting(true);
          }}
        >
          Delete list
        </Button>
      </div>

      {count === 0 ? (
        <p className="mt-8 max-w-[52ch] text-soft">
          Nothing in this list yet. Open any film and press “Add to a list”.{" "}
          <Link href="/films" className={quietLink}>
            Browse films
          </Link>
        </p>
      ) : (
        <ListFilms list={list} loggedFilmIds={loggedFilmIds} />
      )}

      <p className="mt-10 max-w-[52ch] text-sm text-soft">
        Lists are kept in this browser for now, so this one is only here, and only you can see it.
      </p>

      {editOpening > 0 && (
        <ListDetailsWindow
          key={editOpening}
          open={editing}
          title="Edit list"
          action="Save"
          start={list}
          onClose={() => setEditing(false)}
          onSave={(details) => edit(list.id, details)}
        />
      )}

      {askedToDelete && (
        <Dialog open={deleting} onClose={() => setDeleting(false)} title="Delete this list?">
          <p className="max-w-[46ch] text-soft [overflow-wrap:anywhere]">
            “{list.name}” and the notes in it will be gone from this browser. Your log and “Want to watch” are not
            touched.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button onClick={onDelete}>Delete list</Button>
            <Button variant="quiet" onClick={() => setDeleting(false)}>
              Keep it
            </Button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

/** Shown when this browser has no list with the id in the address. */
function ListMissing() {
  return (
    <main className={pageClass}>
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">This list is not on this device</h1>
      <p className="mt-3 max-w-[52ch] text-soft">
        For now a list is kept in the browser it was made in, so it cannot be opened anywhere else, and a link to it
        does not work for other people. It may also have been deleted.
      </p>
      <p className="mt-4">
        <Link href="/profile" className={quietLink}>
          Back to your profile
        </Link>
      </p>
    </main>
  );
}

/** Gray boxes in the same places as the real screen, so nothing jumps when it arrives. */
export function ListLoading() {
  return (
    <main aria-busy="true" aria-label="Loading the list" className={pageClass}>
      <div className="h-5 w-24 rounded-button bg-raised" />
      <div className="mt-3 h-[45px] w-80 max-w-[75%] rounded-button bg-raised" />
      <div className="mt-2.5 h-6 w-40 rounded-button bg-raised" />
      <div className="mt-4 h-11 w-28 rounded-button bg-raised" />
      <div className="mt-8 grid gap-2.5">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="h-[88px] rounded-button bg-raised" />
        ))}
      </div>
    </main>
  );
}

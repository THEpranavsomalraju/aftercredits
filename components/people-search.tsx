"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "@/components/avatar";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { FollowControl, FollowProblem } from "@/components/follows";
import { refusal } from "@/lib/api/ask";
import { PEOPLE_SEARCH_MAX_CHARS, SEARCH_TYPING_PAUSE_MS } from "@/lib/config";
import { peopleSearchAnswerSchema, personAddress, readPeopleSearch, type FoundPerson } from "@/lib/people/shown";

const NOT_LOADED = "The search didn’t load. Try again.";

/** What the last answer was, and the question it answered. */
type Found = { q: string; page: number; people: FoundPerson[]; more: boolean };

/**
 * The search for a person on the People page (#290): a name or an @username, and who it finds as you type
 * (GET /api/v1/people/search). On a wide screen the people found open in a panel under the field. On a phone
 * they are in the page, under it.
 *
 * Typing asks after a short pause, and a question still on its way is dropped, so an old answer never replaces
 * a newer one. Each person found has their name and @username, which open their page, and a Follow button.
 *
 * By keyboard: the down arrow goes from the field into the people found and the arrows move among them, Enter in
 * the field opens the first, and Escape empties the field from anywhere in it.
 */
export function PeopleSearch() {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // On a wide screen the panel closes when something outside it is pressed, and opens again from the field.
  const [open, setOpen] = useState(true);
  const holder = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>(undefined);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const foundId = useId();

  useEffect(() => {
    function closeFromOutside(event: PointerEvent) {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeFromOutside);
    return () => {
      document.removeEventListener("pointerdown", closeFromOutside);
      clearTimeout(typingTimer.current);
      request.current?.abort();
    };
  }, []);

  /** Asks for one page of people, and drops the question before this one if it is still on its way. */
  async function ask(q: string, page: number, before: FoundPerson[]) {
    request.current?.abort();
    const mine = new AbortController();
    request.current = mine;
    setLoading(true);
    let status = 0;
    let body: unknown = null;
    try {
      const response = await fetch(`/api/v1/people/search?${new URLSearchParams({ q, page: String(page) })}`, { signal: mine.signal });
      status = response.status;
      body = await response.json();
    } catch {
      // No answer, or one that was not JSON. Said below, unless a newer question is already on its way.
    }
    if (mine.signal.aborted) return;
    setLoading(false);
    const answer = status === 200 ? peopleSearchAnswerSchema.safeParse(body) : null;
    if (!answer?.success) return setProblem(refusal(body) ?? NOT_LOADED);
    setProblem(null);
    // A person can move onto the next page while this one is read, so one already shown is not shown twice.
    const more = answer.data.people.filter((one) => !before.some((other) => other.username === one.username));
    setFound({ q, page, people: [...before, ...more], more: answer.data.more });
  }

  function onTyped(value: string) {
    setTyped(value);
    setOpen(true);
    clearTimeout(typingTimer.current);
    if (readPeopleSearch(value) === null) {
      // Too short to ask with: whatever was found for the text before goes.
      request.current?.abort();
      setFound(null);
      setProblem(null);
      setLoading(false);
      return;
    }
    typingTimer.current = setTimeout(() => void ask(value.trim(), 1, []), SEARCH_TYPING_PAUSE_MS);
  }

  function clear() {
    onTyped("");
    field.current?.focus();
  }

  const results = () => [...(holder.current?.querySelectorAll<HTMLElement>("[data-result]") ?? [])];

  function onFieldKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape" && typed !== "") {
      event.preventDefault();
      clear();
    } else if (event.key === "ArrowDown" && found && found.people.length > 0) {
      event.preventDefault();
      setOpen(true);
      results()[0]?.focus();
    } else if (event.key === "Enter" && found && found.people.length > 0 && !loading) {
      event.preventDefault();
      router.push(personAddress(found.people[0].username));
    }
  }

  function onResultsKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      clear();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const all = results();
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (at === -1) return;
      event.preventDefault();
      // Up from the first person goes back to the field.
      if (event.key === "ArrowUp" && at === 0) field.current?.focus();
      else all[Math.min(all.length - 1, at + (event.key === "ArrowDown" ? 1 : -1))]?.focus();
    }
  }

  const showing = found !== null || problem !== null;

  return (
    <div ref={holder} className="relative mt-4">
      <label className="relative block">
        <span className="sr-only">Search people</span>
        <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-soft" />
        <TextInput
          ref={field}
          type="search"
          value={typed}
          // One more than a search may be, for the "@".
          maxLength={PEOPLE_SEARCH_MAX_CHARS + 1}
          placeholder="Name or @username"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-controls={foundId}
          className="pl-10"
          onChange={(event) => onTyped(event.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={onFieldKey}
        />
      </label>

      {/* It stays in the page, empty, so a screen reader hears what arrives in it. */}
      <div
        id={foundId}
        aria-live="polite"
        aria-busy={loading}
        onKeyDown={onResultsKey}
        className={
          showing
            ? `mt-1.5 transition-opacity duration-150 ease-out lg:absolute lg:top-full lg:left-0 lg:z-20 lg:w-[380px] lg:rounded-lg lg:border lg:border-line lg:bg-bg lg:px-3.5 lg:shadow-[0_10px_30px_rgb(0_0_0/0.5)] ${
                loading ? "opacity-50" : ""
              } ${open ? "" : "lg:hidden"}`
            : undefined
        }
      >
        {problem !== null ? (
          <p className="py-3.5 text-soft">{problem}</p>
        ) : found === null ? null : found.people.length === 0 ? (
          <p className="py-3.5 text-soft wrap-anywhere">Nobody called “{found.q}”.</p>
        ) : (
          <>
            <ul aria-label="People found">
              {found.people.map((person) => (
                <li key={person.username} className="border-b border-line py-2.5 lg:last:border-b-0">
                  <div className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-3">
                    <Avatar name={person.displayName} picture={pictureAddress(person.username, person.picture)} />
                    <Link href={personAddress(person.username)} data-result className="group grid min-w-0 rounded-xs leading-snug">
                      <span className="truncate font-semibold group-hover:underline">{person.displayName}</span>
                      <span className="truncate text-sm text-soft">@{person.username}</span>
                    </Link>
                    <FollowControl person={person} following={person.following} className="w-[108px] px-0" />
                  </div>
                  <FollowProblem username={person.username} className="mt-1.5" />
                </li>
              ))}
            </ul>
            {found.more && (
              <div className="py-2.5">
                <Button variant="quiet" disabled={loading} onClick={() => void ask(found.q, found.page + 1, found.people)}>
                  Show more
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

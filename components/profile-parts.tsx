import { CaretLeftIcon } from "@phosphor-icons/react/ssr";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { shownLink } from "@/lib/profile/link";
import { pictureAddress } from "@/lib/profile/picture-wire";

// The pieces every part of the profile is set with, so the sections and the screens beside the side column
// line up with each other and with the layers of the Films page (components/film-layers.tsx).

/** The space above a section of the profile: the same as above a layer of the Films page. */
export const sectionClass = "mt-[34px] sm:mt-11";

/** A small control at the end of a section's heading line, or a quiet link among text. The place to press is 44 pixels tall. */
export const quietAction =
  "tap-room cursor-pointer rounded-xs text-sm whitespace-nowrap text-soft transition-colors duration-150 ease-out " +
  "hover:text-ink disabled:pointer-events-none disabled:opacity-40";

/** A link in a sentence, at the size of the words around it. */
export const sentenceLink = "rounded-xs whitespace-nowrap text-ink underline decoration-line underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

/** The same, underlined: for a control that stands in a line of its own. */
export const quietLink = `${quietAction} underline decoration-line underline-offset-4`;

type SectionHeadProps = {
  /** The heading's id, which the section is named by. */
  id: string;
  title: string;
  /** The quiet line beside the heading: a count. */
  note?: ReactNode;
  /** The section's controls, set at the end of the line. */
  children?: ReactNode;
  /** A smaller heading, for a section in the side column. */
  small?: boolean;
};

/** A section's heading line: the heading, a count beside it, and its controls at the end. */
export function SectionHead({ id, title, note, children, small = false }: SectionHeadProps) {
  return (
    <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
      <h2 id={id} className={`leading-[1.3] font-semibold tracking-[-0.01em] ${small ? "text-base" : "text-xl"}`}>
        {title}
      </h2>
      {note && <p className="font-read text-[17px] leading-[1.3] text-soft tabular-nums">{note}</p>}
      {children && <div className={`ml-auto flex flex-wrap items-baseline justify-end ${small ? "gap-x-4" : "gap-x-5"}`}>{children}</div>}
    </div>
  );
}

/** The way back from a screen that opened beside the side column. `href` and `label` are another person's, when the screen is theirs. */
export function BackToProfile({ href = "/profile", label = "Profile" }: { href?: Route; label?: string }) {
  return (
    <Link href={href} className={`${quietAction} inline-flex items-center gap-1`}>
      <CaretLeftIcon aria-hidden="true" weight="bold" className="size-3.5" />
      {label}
    </Link>
  );
}

/** The heading of a screen that opened beside the side column. The person's name stays the page's first heading. */
export function ScreenTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="text-[28px] leading-tight font-bold tracking-tight">
      {children}
    </h2>
  );
}

/**
 * A gray bar where one line of text will be, exactly as tall as that line: put it on an element that has the
 * line's own text classes and holds a space. So what stands in for a line takes the room the line will (#304).
 */
export const lineLoading = "relative before:absolute before:inset-y-1 before:left-0 before:w-full before:rounded-button before:bg-raised";

/**
 * Where the line of counts will be on a person's own profile, at the line's own height. `data-header-loading`
 * says a part of the header is still on its way: the side column holds the favourites back until none is
 * (app/globals.css).
 */
export function CountsLoading() {
  return (
    <p aria-hidden="true" data-header-loading className={`mt-2.5 w-48 max-w-[70%] ${lineLoading}`}>
      &nbsp;
    </p>
  );
}

/** Who a profile is of: what a person typed about themselves. */
export type ProfileIdentityDetails = {
  displayName: string;
  username: string;
  /** The name of their profile picture (lib/profile/picture-wire.ts). Left out, or null, when they have none. */
  picture?: string | null;
  pronouns?: string | null;
  about?: string | null;
  link?: string | null;
};

/**
 * The top of a profile, a person's own or someone else's: their mark, name and @username, their pronouns, about
 * line and link when they gave them. Whatever comes under it (the counts and the controls) is the caller's.
 * On a wide screen it leads the side column, set down it. On a phone it is compact, the mark beside the name.
 *
 * With `person` null it is the person's own header while their name is on its way: gray lines as tall as the
 * name and the @username. Whatever comes under it stays exactly where it is when the name arrives, because it is
 * the same header drawn again, and nothing under it is taken out and put back (#304).
 */
export function ProfileIdentity({ person, children }: { person: ProfileIdentityDetails | null; children?: ReactNode }) {
  return (
    <header>
      {person === null ? (
        // data-header-loading: the side column holds the favourites back until the name is there (app/globals.css).
        <div aria-busy="true" aria-label="Loading your name" data-header-loading className="flex items-start gap-3.5 lg:flex-col lg:gap-4">
          <div className="size-[46px] shrink-0 rounded-full bg-raised" />
          <div aria-hidden="true" className="min-w-0">
            <p className={`w-44 text-3xl leading-[1.15] ${lineLoading}`}>&nbsp;</p>
            <p className={`w-28 ${lineLoading}`}>&nbsp;</p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3.5 lg:flex-col lg:gap-4">
          <Avatar name={person.displayName} size="mark" picture={pictureAddress(person.username, person.picture)} />
          <div className="min-w-0">
            <h1 className="text-3xl leading-[1.15] font-bold tracking-tight wrap-anywhere">{person.displayName}</h1>
            {/* Everything the person typed is drawn as text. */}
            <p className="text-soft wrap-anywhere">
              @{person.username}
              {person.pronouns && <span> · {person.pronouns}</span>}
            </p>
          </div>
        </div>
      )}
      {person?.about && <p className="mt-2.5 max-w-[52ch] wrap-anywhere">{person.about}</p>}
      {person?.link && (
        <p className="mt-1 max-w-[52ch] text-sm">
          {/* Kept links are always https (lib/profile/link.ts). The page it opens learns nothing about this one. */}
          <a
            href={person.link}
            target="_blank"
            rel="noopener nofollow"
            className="rounded-xs text-soft inline-flex min-h-11 items-center pointer-fine:min-h-0 underline decoration-line underline-offset-4 transition-colors duration-150 ease-out wrap-anywhere hover:text-ink"
          >
            {shownLink(person.link)}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}
      {children}
    </header>
  );
}

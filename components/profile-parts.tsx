import { CaretLeftIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { ReactNode } from "react";

// The pieces every part of the profile is set with, so the sections and the screens beside the side column
// line up with each other and with the layers of the Films page (components/film-layers.tsx).

/** The space above a section of the profile: the same as above a layer of the Films page. */
export const sectionClass = "mt-[34px] sm:mt-11";

/** A small control at the end of a section's heading line, or a quiet link among text. The place to press is 44 pixels tall. */
export const quietAction =
  "tap-room cursor-pointer rounded-xs text-sm whitespace-nowrap text-soft transition-colors duration-150 ease-out " +
  "hover:text-ink disabled:pointer-events-none disabled:opacity-40";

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

/** The way back from a screen that opened beside the side column. */
export function BackToProfile() {
  return (
    <Link href="/profile" className={`${quietAction} inline-flex items-center gap-1`}>
      <CaretLeftIcon aria-hidden="true" weight="bold" className="size-3.5" />
      Profile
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

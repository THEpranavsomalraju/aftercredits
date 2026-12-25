import type { Route } from "next";
import type { ReactNode } from "react";
import { Poster } from "@/components/poster";
import { DOUBLE_BILL_LINE_LARGE_MAX_CHARS } from "@/lib/config";
import { formatRuntime } from "@/lib/format";

/** One film of a double bill, as it is drawn. Anything not known is left out. */
export type BillFilmShown = {
  id: string;
  title: string;
  year?: number;
  director?: string;
  poster?: string;
  accent?: string;
  /** The film's page, when it has one. */
  href?: Route;
  /** What stands after the director and the year, as a sentence of its own: the rating a person gave the half they have seen. */
  note?: ReactNode;
};

type DoubleBillProps = {
  films: [BillFilmShown, BillFilmShown];
  /** What links the two. Drawn as text. */
  line: string;
  /** The two running times added up, in minutes. Nothing is said when it is 0. */
  minutes: number;
  /** True while a running time may still arrive. Its line is then held empty, so what stands under it does not move when it does. */
  minutesPending?: boolean;
  /** What stands over the line: the Films page names its double bill of the day here. */
  lead?: ReactNode;
  /**
   * How the words sit beside the posters on a wide screen. One bill alone is centred on its posters. In a list
   * of bills each starts at the top of its posters, so every bill has the same top edge however long its line.
   */
  align?: "centre" | "top";
  /** What stands under the running time: a person's own controls for the bill. */
  children?: ReactNode;
};

/**
 * A double bill: the two posters side by side, the line that links them set large in the reading face, each
 * title in italics with its director and year, and the combined running time. The Films page's double bill of
 * the day and a person's own on their profile are both this, so the two never drift apart.
 *
 * It sits on the grid the walls of posters use (columns of 136 pixels with 14 between), so its posters line up
 * with a row of films above or below it. What it stands in gives it its rules and its space.
 */
export function DoubleBillLayout({ films, line, minutes, minutesPending = false, lead, align = "centre", children }: DoubleBillProps) {
  // The line of the day is a few words. A person's own may run to a sentence, which is set a size smaller.
  const long = line.length > DOUBLE_BILL_LINE_LARGE_MAX_CHARS;
  return (
    <div className={`grid-cols-[repeat(auto-fill,minmax(136px,1fr))] gap-x-3.5 sm:grid ${align === "top" ? "items-start" : "items-center"}`}>
      <ul className="col-span-2 grid grid-cols-2 gap-3.5">
        {films.map((film) => (
          <li key={film.id}>
            <Poster title={film.title} year={film.year} src={film.poster} color={film.accent} href={film.href} sizes="(min-width: 640px) 180px, 45vw" />
          </li>
        ))}
      </ul>
      <div className="col-[3/-1] min-w-0 pt-[18px] sm:pt-0 sm:pl-[26px]">
        {lead}
        <p
          className={`mb-4 font-read tracking-[-0.01em] text-balance wrap-anywhere ${lead ? "mt-1.5" : ""} ${
            long ? "max-w-[30ch] text-[20px] leading-[1.3] sm:text-[22px]" : "max-w-[20ch] text-[26px] leading-[1.2] sm:text-[30px]"
          }`}
        >
          {line}
        </p>
        <dl className="grid gap-2">
          {films.map((film) => (
            <div key={film.id}>
              <dt className="font-read text-[17px] leading-[1.45] italic wrap-anywhere">{film.title}</dt>
              {/* The line keeps its height with nothing on it, so a director who arrives later moves nothing. */}
              <dd className="min-h-[1.45em] text-[15px] leading-[1.45] text-soft tabular-nums">
                {[film.director, film.year].filter(Boolean).join(", ")}
                {film.note && <>. {film.note}</>}
              </dd>
            </div>
          ))}
        </dl>
        {(minutes > 0 || minutesPending) && <p className="mt-4 min-h-5 text-sm text-soft tabular-nums">{minutes > 0 && formatRuntime(minutes)}</p>}
        {children}
      </div>
    </div>
  );
}

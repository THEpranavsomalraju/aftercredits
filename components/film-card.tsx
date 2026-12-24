import type { Route } from "next";
import type { ReactNode } from "react";
import { Lean } from "@/components/lean";
import { Poster } from "@/components/poster";

type FilmCardProps = {
  /** What a poster needs. `href` is missing for a film with no page of its own. */
  film: { id: string; title: string; year?: number; poster?: string; accent?: string; href?: Route };
  /**
   * True on the wall of every film, where the poster grows into the film's page. A name for that can be used
   * once on a page, and the rows above the wall can show the same film, so they leave it off.
   */
  grows?: boolean;
  /** Tells the browser how wide the poster is drawn, so it picks the right image size. */
  sizes?: string;
  /** One more quiet line under the title and year, such as a rating and a day. */
  children?: ReactNode;
};

/** One film in a list of posters: the poster, which opens the film, and its title and year under it. */
export function FilmCard({ film, grows = false, sizes = "(min-width: 640px) 180px, 45vw", children }: FilmCardProps) {
  return (
    <li>
      <Lean>
        <Poster
          title={film.title}
          year={film.year}
          src={film.poster}
          color={film.accent}
          href={film.href}
          sizes={sizes}
          transitionName={grows ? `poster-${film.id}` : undefined}
        />
      </Lean>
      {/* The poster's link already says both, so a screen reader is not told twice. */}
      <p aria-hidden="true" className="mt-2 flex items-baseline gap-2 text-sm leading-snug">
        <span className="truncate">{film.title}</span>
        <span className="ml-auto shrink-0 text-soft tabular-nums">{film.year}</span>
      </p>
      {children}
    </li>
  );
}

import type { Route } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { PersonPhoto } from "@/components/person-photo";
import { crewAddress, type CrewMember, type CrewRole } from "@/lib/films/crew";

type CrewNamesProps = {
  people: CrewMember[];
  /** The role the names are credited in. Each name opens that person's films in this role. */
  role: CrewRole;
  /** What goes between two names. */
  separator?: string;
  /** Set this to draw a small photo before each name, or their initials when TMDB has no photo. */
  photos?: boolean;
};

/** Crew names in a line, each one a quiet link to that person's other films. */
export function CrewNames({ people, role, separator = ", ", photos = false }: CrewNamesProps) {
  return people.map((person, place) => (
    <Fragment key={person.id}>
      {place > 0 && separator}
      {/* Quiet: the same color as the text around it, underlined on hover. The focus ring comes from globals.css. */}
      {photos ? (
        // The photo and the name stay together when the line wraps.
        <Link
          href={crewAddress(person.id, role) as Route}
          className="inline-flex items-center gap-2 rounded-xs align-middle hover:underline"
        >
          <span className="block w-7 flex-none">
            <PersonPhoto name={person.name} photoPath={person.photoPath} sizes="28px" small nameBeside eager />
          </span>
          {person.name}
        </Link>
      ) : (
        <Link href={crewAddress(person.id, role) as Route} className="rounded-xs hover:underline">
          {person.name}
        </Link>
      )}
    </Fragment>
  ));
}

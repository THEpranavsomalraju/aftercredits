import type { Route } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { crewAddress, type CrewMember, type CrewRole } from "@/lib/films/crew";

type CrewNamesProps = {
  people: CrewMember[];
  /** The role the names are credited in. Each name opens that person's films in this role. */
  role: CrewRole;
  /** What goes between two names. */
  separator?: string;
  /** Extra classes for each name, and only the names: what goes between them stays as the text around it. */
  nameClass?: string;
};

/** Crew names in a line, each one a quiet link to that person's other films. */
export function CrewNames({ people, role, separator = ", ", nameClass = "" }: CrewNamesProps) {
  return people.map((person, place) => (
    <Fragment key={person.id}>
      {place > 0 && separator}
      {/* Quiet: the same color as the text around it, underlined on hover. The focus ring comes from globals.css. */}
      <Link href={crewAddress(person.id, role) as Route} className={`rounded-xs hover:underline ${nameClass}`}>
        {person.name}
      </Link>
    </Fragment>
  ));
}

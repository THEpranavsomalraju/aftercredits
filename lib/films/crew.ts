import { z } from "zod";

// The crew roles a film page names, and the screen that lists one person's films in a role.

/** The crew roles a film page names. */
export const CREW_ROLES = ["director", "cinematography", "editing", "music", "writing"] as const;
export type CrewRole = (typeof CREW_ROLES)[number];

/** The jobs a person can be opened in: the crew roles, and acting. The id is what goes in the address: /crew/151?job=cinematography. */
export const PERSON_JOBS = [...CREW_ROLES, "acting"] as const;
export type PersonJob = (typeof PERSON_JOBS)[number];

/**
 * One person in a film's crew. The id is TMDB's id for the person.
 * "photoPath" is the path of their photo on TMDB: "/abc.jpg". Only a director has one, and only when TMDB does.
 */
export type CrewMember = { id: number; name: string; photoPath?: string };

/** The name of each job, as the person's screen shows it in the links between jobs. */
export const CREW_ROLE_NAMES: Record<PersonJob, string> = {
  director: "Directing",
  cinematography: "Cinematography",
  editing: "Editing",
  music: "Music",
  writing: "Writing",
  acting: "Acting",
};

// How the line under a person's name starts: "Cinematography on 34 films".
const ROLE_LINE_STARTS: Record<PersonJob, string> = {
  director: "Directed",
  cinematography: "Cinematography on",
  editing: "Edited",
  music: "Music for",
  writing: "Wrote",
  acting: "Acted in",
};

/** The line under a person's name: "Cinematography on 34 films", "Directed 1 film". */
export function crewRoleLine(role: PersonJob, filmCount: number): string {
  return `${ROLE_LINE_STARTS[role]} ${filmCount} ${filmCount === 1 ? "film" : "films"}`;
}

/** The address of a person's films in one job. */
export function crewAddress(personId: number, role: PersonJob): string {
  return `/crew/${personId}?job=${role}`;
}

/**
 * The letters that stand in for a person who has no photo: the first letter of their first and last names.
 * "Marlon Brando" gives "MB", and a single name gives one letter.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = Array.from(words[0] ?? "")[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** The person id in a crew address. Only whole numbers above zero, written in digits. */
export const crewIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,9}$/)
  .transform(Number);

/** The ?job= part of a crew address. Anything that is not one of the jobs counts as no job at all. */
export const crewJobSchema = z.enum(PERSON_JOBS).optional().catch(undefined);

/**
 * The role to show for a person, given how many films they have in each role.
 * The role asked for, when they have films in it. Otherwise the role they have
 * the most films in. Null when they have no films in any role.
 */
export function pickCrewRole(asked: PersonJob | undefined, filmCounts: Record<PersonJob, number>): PersonJob | null {
  if (asked && filmCounts[asked] > 0) return asked;

  let best: PersonJob | null = null;
  for (const role of PERSON_JOBS) {
    // On a tie the earlier job in PERSON_JOBS wins, so acting only wins outright.
    if (filmCounts[role] > (best ? filmCounts[best] : 0)) best = role;
  }
  return best;
}

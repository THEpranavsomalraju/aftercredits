import type { Route } from "next";
import Link from "next/link";
import { PersonPhoto } from "@/components/person-photo";
import { crewAddress } from "@/lib/films/crew";
import type { CastMember } from "@/lib/films/types";

/**
 * A film's top-billed cast: a photo, the name and the character for each person. The name opens the films they acted in.
 * On a narrow screen it is a list, one person to a line. On a wider one the people stand side by side.
 * Nothing at all, heading included, for a film with no cast.
 */
export function FilmCast({ cast }: { cast: CastMember[] }) {
  if (cast.length === 0) return null;

  return (
    <section aria-labelledby="film-cast" className="mt-8 max-w-[62ch]">
      <h2 id="film-cast" className="text-sm text-soft">
        Cast
      </h2>
      <ul className="mt-2.5 grid gap-2.5 min-[560px]:grid-cols-5 min-[560px]:gap-3.5">
        {cast.map((person, place) => (
          // A film saved when we kept only names has no ids, and two of its cast may share a name.
          <li
            key={person.id ?? `${place}-${person.name}`}
            className="group relative flex items-center gap-3 min-[560px]:block"
          >
            <span className="block w-11 flex-none min-[560px]:w-auto">
              <PersonPhoto name={person.name} photoPath={person.photoPath} sizes="(min-width: 560px) 100px, 44px" nameBeside />
            </span>
            <span className="block min-w-0 min-[560px]:mt-2">
              {person.id === undefined ? (
                <span className="block text-[15px] leading-snug [overflow-wrap:anywhere]">{person.name}</span>
              ) : (
                // The link covers the photo too, so pressing anywhere on the person opens their page.
                <Link
                  href={crewAddress(person.id, "acting") as Route}
                  className="block rounded-xs text-[15px] leading-snug [overflow-wrap:anywhere] group-hover:underline after:absolute after:inset-0"
                >
                  {person.name}
                </Link>
              )}
              {person.character !== "" && (
                <span className="mt-0.5 block text-sm leading-snug text-soft [overflow-wrap:anywhere]">{person.character}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

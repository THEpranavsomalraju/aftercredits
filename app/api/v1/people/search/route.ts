import { check } from "@/lib/api/answers";
import { requireUser } from "@/lib/auth/session";
import { refuseOverLimit } from "@/lib/limits";
import { answerWithPerson } from "@/lib/people/answers";
import { findPeople } from "@/lib/people/search";
import { peopleSearchAskedSchema, type PeopleSearchAnswer } from "@/lib/people/shown";

/**
 * People for what a person typed on the People page: /api/v1/people/search?q=mar&page=2
 *
 * It finds a username that starts with the text, or a name with a word that starts with it. Capitals do not
 * matter. An "@" in front looks at usernames only. The text is PEOPLE_SEARCH_MIN_CHARS to PEOPLE_SEARCH_MAX_CHARS
 * characters, not counting the "@", and anything else is a 400.
 *
 * Signed-in people only. It never answers with the person asking, a person who has not chosen a username, or a
 * person a block stands between in either direction, and nothing in the answer says anyone was left out. Each
 * person comes with their name, their username and whether the person asking follows them, and nothing else:
 * no count of any kind. They come in alphabetical order.
 */
export async function GET(request: Request) {
  // 1. Who is asking? Signed out gets a 401.
  const reader = await requireUser();
  if (reader instanceof Response) return reader;

  const over = await refuseOverLimit("people-search", reader.id);
  if (over) return over;

  // 2. Is what they sent valid?
  const sent = new URL(request.url).searchParams;
  const asked = check(peopleSearchAskedSchema, { q: sent.get("q") ?? "", page: sent.get("page") ?? undefined });
  if (asked instanceof Response) return asked;

  // 3. Read, as reader.id. Who this reader may be shown is decided in the query itself.
  return answerWithPerson(async () => Response.json((await findPeople(reader.id, asked.q, asked.page)) satisfies PeopleSearchAnswer));
}

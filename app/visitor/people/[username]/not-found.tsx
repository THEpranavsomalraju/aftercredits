import { PersonNotFound } from "@/components/person-not-found";

// Shown for every address a signed-out visitor may open that names nobody, or no public list: a username nobody
// has, a person who has not chosen one, a list that is "only me" and an id no list has. One page for all of them.
export default function NotFound() {
  return <PersonNotFound visitor />;
}

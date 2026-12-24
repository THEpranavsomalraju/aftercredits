import { PersonNotFound } from "@/components/person-not-found";

// Shown for every address under /@username that names nobody this reader may be shown: a username nobody has,
// and a person a block stands between, in either direction. It is one page, so nothing tells them apart.
export default function NotFound() {
  return <PersonNotFound />;
}

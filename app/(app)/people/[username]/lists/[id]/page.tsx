import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { PersonList } from "@/components/person-list";
import { PersonLoading, PersonProfile, type PersonOnPage } from "@/components/person-profile";
import { BackToProfile } from "@/components/profile-parts";
import { listOfPerson } from "@/lib/lists/public";
import type { PublicList } from "@/lib/lists/wire";
import { personAddress } from "@/lib/people/shown";
import { getPersonFor } from "@/lib/people/source";
import { firstName } from "@/lib/responses/model";

/** The list in the address, when it is this person's and this reader may read it (listOfPerson). Asked once for a page. */
const getListOf = cache((username: string, listId: string, readerId: string): Promise<PublicList | null> => listOfPerson(username, listId, readerId));

/** The page's name in the browser's tab. The same for everything a reader may not be shown, as the page is. */
export async function generateMetadata({ params }: PageProps<"/people/[username]/lists/[id]">): Promise<Metadata> {
  const { username, id } = await params;
  const read = await getPersonFor(username);
  const list = read && "person" in read && !read.yours ? await getListOf(read.person.username, id, read.readerId) : null;
  return { title: list ? list.name : "Person not found" };
}

// One of a person's public lists, at /@username/lists/<id>, beside their profile's side column.
export default function PersonListPage({ params }: PageProps<"/people/[username]/lists/[id]">) {
  return (
    // Who this is, whether this reader may be shown them, and which list are only known per request.
    <Suspense fallback={<PersonLoading />}>
      <OneList params={params} />
    </Suspense>
  );
}

async function OneList({ params }: Pick<PageProps<"/people/[username]/lists/[id]">, "params">) {
  const { username, id } = await params;
  return <PersonProfile username={username}>{(person) => <ListScreen {...person} listId={id} />}</PersonProfile>;
}

async function ListScreen({ person, readerId, listId }: PersonOnPage & { listId: string }) {
  const list = await getListOf(person.username, listId, readerId);
  // The same page as a person who is not there: nobody learns from it that a private list exists.
  if (list === null) notFound();

  return (
    <>
      <BackToProfile href={personAddress(person.username)} label={`${firstName(person.displayName)}’s profile`} />
      <PersonList list={list} />
    </>
  );
}

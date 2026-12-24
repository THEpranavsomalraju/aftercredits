import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { PersonList } from "@/components/person-list";
import { PersonForVisitorsProfile, PersonLoading, type PersonForVisitorsOnPage } from "@/components/person-profile";
import { BackToProfile } from "@/components/profile-parts";
import { listForVisitors } from "@/lib/lists/public";
import type { PublicList } from "@/lib/lists/wire";
import { personAddress } from "@/lib/people/shown";
import { getPersonForVisitors } from "@/lib/people/source";
import { firstName } from "@/lib/responses/model";

/** The list in the address, when it is this person's and public (listForVisitors). Asked once for a page. */
const getListOf = cache((username: string, listId: string): Promise<PublicList | null> => listForVisitors(username, listId));

/** The page's name in the browser's tab. The same for everything a visitor may not be shown, as the page is. */
export async function generateMetadata({ params }: PageProps<"/visitor/people/[username]/lists/[id]">): Promise<Metadata> {
  const { username, id } = await params;
  const read = await getPersonForVisitors(username);
  const list = read && "person" in read ? await getListOf(read.person.username, id) : null;
  return { title: list ? list.name : "Person not found" };
}

// One of a person's public lists, for a visitor who is not signed in (#297), at /@username/lists/<id>.
export default function VisitorPersonListPage({ params }: PageProps<"/visitor/people/[username]/lists/[id]">) {
  return (
    <Suspense fallback={<PersonLoading />}>
      <OneList params={params} />
    </Suspense>
  );
}

async function OneList({ params }: Pick<PageProps<"/visitor/people/[username]/lists/[id]">, "params">) {
  const { username, id } = await params;
  return <PersonForVisitorsProfile username={username}>{(person) => <ListScreen {...person} listId={id} />}</PersonForVisitorsProfile>;
}

async function ListScreen({ person, listId }: PersonForVisitorsOnPage & { listId: string }) {
  const list = await getListOf(person.username, listId);
  // The same page as a person who is not there: nobody learns from it that a private list exists.
  if (list === null) notFound();

  return (
    <>
      <BackToProfile href={personAddress(person.username)} label={`${firstName(person.displayName)}’s profile`} />
      {/* No film here is a link: a film's page needs an account. */}
      <PersonList list={list} linked={false} />
    </>
  );
}

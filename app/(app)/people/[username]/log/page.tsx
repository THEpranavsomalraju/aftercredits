import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PersonLog } from "@/components/person-log";
import { PersonLoading, PersonProfile, type PersonOnPage } from "@/components/person-profile";
import { BackToProfile } from "@/components/profile-parts";
import { logYearsOf, publicLogsOf } from "@/lib/people/profile";
import { logYearSchema, personAddress } from "@/lib/people/shown";
import { getPersonFor } from "@/lib/people/source";
import { firstName } from "@/lib/responses/model";

export async function generateMetadata({ params }: PageProps<"/people/[username]/log">): Promise<Metadata> {
  const read = await getPersonFor((await params).username);
  return { title: read && "person" in read ? `${firstName(read.person.displayName)}’s log` : "Person not found" };
}

// Someone else's whole log, at /@username/log, beside their profile's side column. `?year=2025` narrows it to
// the films watched in one year.
export default function PersonLogPage({ params, searchParams }: PageProps<"/people/[username]/log">) {
  return (
    // Who this is, whether this reader may be shown them, and the year are only known per request.
    <Suspense fallback={<PersonLoading />}>
      <WholeLog params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function WholeLog({ params, searchParams }: Pick<PageProps<"/people/[username]/log">, "params" | "searchParams">) {
  const [{ username }, { year: asked }] = await Promise.all([params, searchParams]);
  // Anything that is not a year means every year, as on a person's own log.
  const year = logYearSchema.safeParse(asked).data ?? null;
  return <PersonProfile username={username}>{(person) => <LogScreen {...person} year={year} />}</PersonProfile>;
}

async function LogScreen({ person, readerId, year }: PersonOnPage & { year: number | null }) {
  const [start, years] = await Promise.all([
    publicLogsOf(readerId, person.username, { year: year ?? undefined }),
    logYearsOf(readerId, person.username),
  ]);
  // Each read asks again whether this reader may be shown the person. Null is a block made since the page began.
  if (start === null || years === null) notFound();

  return (
    <>
      <BackToProfile href={personAddress(person.username)} label={`${firstName(person.displayName)}’s profile`} />
      {/* The year is read again in the browser, where going from year to year is quicker than a new page. */}
      <PersonLog username={person.username} name={firstName(person.displayName)} years={years} filmsLogged={person.filmsLogged} start={start} startYear={year} />
    </>
  );
}

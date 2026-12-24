import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PersonLoading, PersonProfile, type PersonOnPage } from "@/components/person-profile";
import { BackToProfile, quietLink, ScreenTitle } from "@/components/profile-parts";
import { SharedRows } from "@/components/you-and-them";
import { tooManyLine } from "@/lib/api/answers";
import { formatCount, formatFilmCount } from "@/lib/format";
import { overLimit } from "@/lib/limits";
import { sharedPageWith } from "@/lib/people/shared";
import { personAddress, personSharedAddress, sharedPageSchema } from "@/lib/people/shown";
import { getPersonFor } from "@/lib/people/source";
import { firstName } from "@/lib/responses/model";

export async function generateMetadata({ params }: PageProps<"/people/[username]/shared">): Promise<Metadata> {
  const read = await getPersonFor((await params).username);
  return { title: read && "person" in read ? `You and ${firstName(read.person.displayName)}` : "Person not found" };
}

// Every film the reader and one other person both rated, at /@username/shared, beside that person's side column.
// `?page=2` is the next page of them.
export default function SharedPage({ params, searchParams }: PageProps<"/people/[username]/shared">) {
  return (
    // Who this is, whether this reader may be shown them, and the page are only known per request.
    <Suspense fallback={<PersonLoading />}>
      <Shared params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Shared({ params, searchParams }: Pick<PageProps<"/people/[username]/shared">, "params" | "searchParams">) {
  const [{ username }, { page: asked }] = await Promise.all([params, searchParams]);
  // Anything that is not a page number means the first page.
  const page = sharedPageSchema.safeParse(asked).data ?? 1;
  return <PersonProfile username={username}>{(person) => <SharedScreen {...person} page={page} />}</PersonProfile>;
}

async function SharedScreen({ person, readerId, page }: PersonOnPage & { page: number }) {
  const name = firstName(person.displayName);
  const back = <BackToProfile href={personAddress(person.username)} label={`${name}’s profile`} />;

  // Counted like the route that gives the same answer: each page reads every rated log of both people.
  const waitSeconds = await overLimit("people-shared", readerId);
  if (waitSeconds !== null) {
    return (
      <>
        {back}
        <p className="mt-4 max-w-[46ch] text-soft">{tooManyLine(waitSeconds)}</p>
      </>
    );
  }

  const shared = await sharedPageWith(readerId, person.username, page);
  // The read asks again whether this reader may be shown the person. Null is a block made since the page began.
  if (shared === null) notFound();

  return (
    <>
      {back}
      <section aria-labelledby="shared-films" className="mt-4">
        <ScreenTitle id="shared-films">You and {name}</ScreenTitle>
        <p className="mt-1.5 text-soft tabular-nums">
          {shared.total === 0 ? "Nothing you’ve both rated" : `${formatFilmCount(shared.total)} you’ve both rated`}
        </p>
        {shared.films.length > 0 && <SharedRows films={shared.films} name={name} className="mt-5 border-y border-line" />}
        {shared.pages > 1 && (
          <nav aria-label="Pages" className="mt-5 flex flex-wrap items-baseline gap-x-6 gap-y-2">
            {page > 1 && (
              <Link href={personSharedAddress(person.username, Math.min(page, shared.pages + 1) - 1)} className={quietLink}>
                Previous
              </Link>
            )}
            <p className="text-sm text-soft tabular-nums">
              Page {formatCount(page)} of {formatCount(shared.pages)}
            </p>
            {page < shared.pages && (
              <Link href={personSharedAddress(person.username, page + 1)} className={quietLink}>
                Next
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}

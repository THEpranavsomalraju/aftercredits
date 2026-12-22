import type { Metadata } from "next";
import { Suspense } from "react";
import { ListLoading, ListScreen } from "@/components/list-screen";
import { getMyLoggedFilmIds } from "@/lib/profile/source";

// The list's name is only known in the browser, where the list is kept.
export const metadata: Metadata = { title: "List" };

// One of the person's own lists, at its own address.
export default function ListPage({ params }: PageProps<"/lists/[id]">) {
  return (
    // Which list this is depends on the address, which is only known per request.
    <Suspense fallback={<ListLoading />}>
      <ListDetail params={params} />
    </Suspense>
  );
}

async function ListDetail({ params }: Pick<PageProps<"/lists/[id]">, "params">) {
  const { id } = await params;
  // The lists themselves live in the browser, so the screen reads them there. The log comes from here.
  return <ListScreen listId={id} loggedFilmIds={await getMyLoggedFilmIds()} />;
}

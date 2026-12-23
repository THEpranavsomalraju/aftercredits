import type { Metadata } from "next";
import { Suspense } from "react";
import { ListLoading, ListScreen } from "@/components/list-screen";
import { getLogSurroundings } from "@/lib/logs/source";

// The list's name is only known in the browser, which reads the person's lists.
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
  // The lists and the person's log are both read in the browser, from the account or from the browser itself.
  return <ListScreen listId={id} around={await getLogSurroundings()} />;
}

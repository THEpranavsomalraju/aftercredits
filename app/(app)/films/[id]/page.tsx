import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getFilm } from "@/lib/films/source";

// Placeholder film page, so links to films lead somewhere. The real page is ticket #17.
export default function FilmPage({ params }: PageProps<"/films/[id]">) {
  return (
    <main className="mx-auto w-full max-w-[1120px] px-4 pt-7">
      {/* Which film this is depends on the address, which is only known per request. */}
      <Suspense fallback={<div className="h-10 w-64 rounded-button bg-raised" />}>
        <FilmSummary params={params} />
      </Suspense>
    </main>
  );
}

async function FilmSummary({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const film = await getFilm(id);
  if (!film) notFound();

  return (
    <>
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">{film.title}</h1>
      <p className="mt-2 text-soft">
        {film.year}, directed by {film.director}
      </p>
      <p className="mt-4 max-w-[56ch]">{film.synopsis}</p>
      <p className="mt-6 text-sm text-soft">The full film page is on its way.</p>
    </>
  );
}

import Link from "next/link";
import { buttonClass } from "@/components/button";

/**
 * Shown for every address under /@username that names nobody the reader may be shown. It is one page with one
 * set of words, so nothing tells apart a username nobody has, a person who has not chosen one, and a person a
 * block stands between. `visitor` is the page a signed-out visitor gets: the same words, without the way to
 * People, which needs an account.
 */
export function PersonNotFound({ visitor = false }: { visitor?: boolean }) {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">That person isn&rsquo;t here</h1>
      <p className="max-w-[46ch] text-soft">The link may be old, or the username mistyped.</p>
      {!visitor && (
        <Link href="/people" className={`${buttonClass("white")} mt-2`}>
          Go to People
        </Link>
      )}
    </main>
  );
}

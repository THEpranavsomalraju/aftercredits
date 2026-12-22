import Link from "next/link";
import { buttonClass } from "@/components/button";

// Shown when the address names a film we do not have.
export default function FilmNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">We do not have that film</h1>
      <p className="max-w-[46ch] text-soft">The link may be old, or the film may not be in the catalog yet.</p>
      <Link href="/films" className={`${buttonClass("white")} mt-2`}>
        Browse films
      </Link>
    </main>
  );
}

import Link from "next/link";
import { buttonClass } from "@/components/button";

// Shown for every address under /@username that names nobody this reader may be shown: a username nobody has,
// and a person a block stands between, in either direction. It is one page, so nothing tells them apart.
export default function PersonNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-4xl leading-tight font-bold tracking-tight text-balance">That person isn&rsquo;t here</h1>
      <p className="max-w-[46ch] text-soft">The link may be old, or the username mistyped.</p>
      <Link href="/people" className={`${buttonClass("white")} mt-2`}>
        Go to People
      </Link>
    </main>
  );
}

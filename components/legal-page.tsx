import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "@/components/site-footer";
import { APP_NAME } from "@/lib/config";

/** One thing the page says: the fact, and under it what the fact covers. `meaning` is left out when the statement says it all. */
export type LegalLine = { statement: string; meaning?: ReactNode };

export type LegalSection = { heading: string; lines: LegalLine[] };

type LegalPageProps = {
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
  /** The month the words last changed. Changed by hand, with the words. */
  lastChanged: string;
};

/** A link inside a line of one of these pages. */
export const legalLink = "text-ink underline decoration-soft underline-offset-4 transition-colors duration-150 ease-out hover:decoration-ink";

/**
 * The privacy and terms pages: one column of text, set like "What you can count on" (app/promises/page.tsx).
 * Both are public pages: signed-out visitors can read them (see lib/auth/paths.ts).
 */
export function LegalPage({ title, intro, sections, lastChanged }: LegalPageProps) {
  return (
    <>
      <main className="mx-auto w-full max-w-[60ch] flex-1 px-4 pt-11 pb-14">
        <p className="text-xl font-bold tracking-tight">
          <Link href="/" className="tap-room hover:underline">
            {APP_NAME}
          </Link>
        </p>

        <h1 className="mt-10 text-4xl leading-tight font-bold tracking-tight text-balance">{title}</h1>
        <p className="mt-4 text-pretty text-soft">{intro}</p>

        {sections.map(({ heading, lines }) => (
          <section key={heading} aria-labelledby={idOf(heading)}>
            <h2 id={idOf(heading)} className="mt-14 scroll-mt-6 text-xl leading-tight font-semibold">
              {heading}
            </h2>
            <ul className="mt-5 flex flex-col gap-6">
              {lines.map(({ statement, meaning }) => (
                <li key={statement}>
                  <p className="font-semibold">{statement}</p>
                  {meaning && <p className="mt-1 text-pretty text-soft">{meaning}</p>}
                </li>
              ))}
            </ul>
          </section>
        ))}

        <p className="mt-14 text-sm text-soft">Last changed: {lastChanged}</p>
      </main>
      <SiteFooter narrow />
    </>
  );
}

/** "Who can see what" as "who-can-see-what", for the heading's id. */
function idOf(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

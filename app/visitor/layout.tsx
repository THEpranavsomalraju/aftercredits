import type { Metadata } from "next";
import { buttonClass } from "@/components/button";
import { SiteFooter } from "@/components/site-footer";

// The pages drawn for a visitor who is not signed in (#297): for now, the public parts of a person's profile.
// Nobody opens an address under /visitor by name. The sign-in gate (proxy.ts) hands a signed-out visitor's
// request for /@username here, and the address bar keeps the "@".
//
// NOTHING UNDER THIS FOLDER MAY READ WHO IS ASKING: no cookies, no session, no requireUser. That is what keeps a
// signed-in reader's page and this one apart: they are different pages, and this one cannot know a reader.
// A test reads every file here and fails when one does (app/visitor/no-reader.test.ts).

export const metadata: Metadata = {
  // Whether search engines may list people's pages is not decided, so for now they are asked not to.
  robots: { index: false, follow: false },
};

// The shell around a visitor's page: no links to pages that need an account, and no log window.
export default function VisitorLayout({ children }: LayoutProps<"/visitor">) {
  return (
    <>
      {/* The first Tab stop on every page. It sits above the screen until the keyboard reaches it. */}
      <a href="#content" className={`${buttonClass("white")} absolute top-3 left-4 z-20 -translate-y-[200%] focus:translate-y-0`}>
        Skip to content
      </a>
      {children}
      <SiteFooter />
    </>
  );
}

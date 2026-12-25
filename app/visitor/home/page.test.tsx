import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CARD_MIN_FILMS, EVERYONE_MIN_RATINGS, FIRST_VISIT_FILMS, RATING_MAX } from "@/lib/config";
import { demoPeople } from "@/lib/demo/people";
import FirstVisitHome from "./page";

// The home page a visitor who is not signed in gets (#261): its words and where its links lead. The films arrive
// after the words, from TMDB, and are tested in lib/home/first-visit.test.ts and lib/films/layers.test.ts. Here
// they never arrive, which is the page as it stands when TMDB cannot be asked.
// tests/account/first-visitor-home.spec.ts opens the page in a browser, signed out and signed in.

// There is no Next.js here, so its link is a plain <a> that keeps what it was given.
vi.mock("next/link", () => ({
  default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("next/cache", () => ({ cacheLife: () => {}, io: async () => {} }));
vi.mock("@/components/first-visit-carousel", () => ({ FirstVisitCarousel: () => null }));

const html = renderToStaticMarkup(<FirstVisitHome />);
/** The words on the page, without the markup around them. */
const words = html.replace(/<[^>]+>/g, " ").replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const linksTo = (address: string) => [...html.matchAll(/<a href="([^"]+)"[^>]*>(.*?)<\/a>/g)].filter(([, href]) => href === address).map(([, , label]) => label);

describe("the first visitor's home page", () => {
  it("says they are early, that the site is in beta, and how to be among the first", () => {
    expect(html).toContain("<h1");
    expect(words).toContain("You’re early");
    expect(words).toContain("the first ten are one-line jokes");
    expect(words).toContain("Here those are one tab over, in Thoughts, and Reviews holds the ones that say something about the film.");
    expect(words).toContain("It’s in beta and hardly anyone has written yet.");
    expect(words).toContain("Import your history or review a few films, and you’re among the first.");
  });

  it("names the five things that are different here, and last what is not built yet", () => {
    const headings = [...html.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map(([, heading]) => heading);
    expect(headings).toEqual(["Double bills", "Reviews and Thoughts", "The Everyone score", "You on film", "Your Letterboxd history", "In progress"]);
    expect(words).toContain("Not built yet");
    expect(words).toContain("built to stand up to review bombing");
  });

  it("has the Reviews and Thoughts tabs as real tabs, with Reviews chosen first and an example in each", () => {
    expect(html).toMatch(/role="tablist"/);
    const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*aria-selected="(true|false)"[^>]*>(.*?)<\/button>/g)].map(([, on, label]) => [label, on]);
    expect(tabs).toEqual([["Reviews", "true"], ["Thoughts", "false"]]);
    // Reviews is what shows before any script runs. Thoughts is on the page, invisible.
    expect(html).toMatch(/id="sorted-panel-reviews"[^>]*class="[^"]*pt-5 "/);
    expect(html).toMatch(/id="sorted-panel-thoughts"[^>]*class="[^"]*invisible"/);
    expect(words).toContain("An example");
    expect(words).toContain("Travis turns his chair away from the glass");
    expect(words).toContain("In Reviews");
    expect(words).toContain("Cinema is back.");
    expect(words).toContain("In Thoughts It doesn’t point to anything in the film.");
    // The examples are nobody's, and nothing on the page looks like an appeal that can be sent.
    expect(words).not.toContain("This is a review");
  });

  it("writes its example about a film in the list the carousel shows", () => {
    expect(FIRST_VISIT_FILMS).toContain(655);
    expect(words).toContain("Paris, Texas 1984");
  });

  it("links to the join page, to seeing a history first and to the promises, and to nothing that needs an account", () => {
    expect(linksTo("/join")).toEqual(["Sign in", "Create account", "Create account"]);
    expect(linksTo("/try")).toEqual(["See your film history first", "See your film history first"]);
    expect(linksTo("/promises")).toEqual(["What you can count on"]);
    const addresses = [...html.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href);
    expect(new Set(addresses)).toEqual(new Set(["/join", "/try", "/promises"]));
  });

  it("takes every number in a sentence from lib/config.ts", () => {
    expect(words).toContain(`give it up to ${RATING_MAX} stars`);
    expect(words).toContain(`Until ${EVERYONE_MIN_RATINGS} people here have rated a film`);
    expect(words).toContain(`Log ${CARD_MIN_FILMS} films`);
  });

  it("stands with no films, no score and no double bill when TMDB has not answered", () => {
    expect(html).not.toContain("<img");
    expect(html).not.toMatch(/In cinemas|Made-up films|Double bill of the day|TMDB’s average, until/);
  });

  it("shows no made-up person, and none of the words the site never uses", () => {
    for (const person of demoPeople) expect(words).not.toContain(person.name);
    // docs/VOICE.md, "Words that are never used", and the ones it rules out for talking like a person.
    expect(words).not.toMatch(/\b(seamless|journey|unlock|dive|elevate|curate|passion|cinephile|film lover|community|welcome to|let’s|simply|just|easily|we|our|sorry|please)\b/i);
    expect(words).not.toContain("!");
    // Letterboxd is named only as where an export comes from, and "watchlist" only as the name of its file.
    expect(words.match(/Letterboxd/g)).toHaveLength(1);
    expect(words.replace("watchlist.csv", "")).not.toMatch(/watchlist|diary entry|\blikes\b/i);
  });

  it("closes on who makes it, and claims nothing about when anything is built", () => {
    expect(words).toContain("Made by four students, for people who take films as more than entertainment.");
    expect(words).not.toMatch(/\b(soon|next (week|month|year)|coming|by (January|February|March|spring|summer))\b/i);
  });

  it("is a page search engines may list, under the layout that asks them to leave people's pages out", async () => {
    const { metadata } = await import("./page");
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });
});

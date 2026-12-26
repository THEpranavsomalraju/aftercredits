import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EveryoneList, EveryoneOnHalation } from "./everyone-list";
import { FollowsProvider } from "./follows";

// There is no Next.js here, so its link is a plain <a> that keeps what it was given.
vi.mock("next/link", () => ({
  default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const people = [
  { username: "ines_v", displayName: "Inès Varga", following: false },
  { username: "otto_b", displayName: "Otto <b>Brandt</b>", following: true },
];
const draw = (list: React.ReactNode) => renderToStaticMarkup(<FollowsProvider account="11111111-1111-4111-8111-111111111111">{list}</FollowsProvider>);

describe("EveryoneOnHalation", () => {
  it("says one plain line when nobody else is on the site, and draws no list and no button", () => {
    const html = draw(<EveryoneOnHalation start={{ people: [], more: false }} />);
    expect(html).toContain("Nobody else is here yet.");
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("<button");
  });

  it("draws each person in the order given, with their name and @username as a link to their page and a Follow button", () => {
    const html = draw(<EveryoneOnHalation start={{ people, more: false }} />);
    expect(html).not.toContain("Nobody else is here yet.");
    expect(html.indexOf("@ines_v")).toBeLessThan(html.indexOf("@otto_b"));
    expect(html).toContain('href="/@ines_v"');
    expect(html).toContain('href="/@otto_b"');
    // A name is text, never HTML.
    expect(html).toContain("Otto &lt;b&gt;Brandt&lt;/b&gt;");
    // Followed already shows as followed.
    expect(html).toMatch(/aria-pressed="false"[^>]*data-follow="ines_v"/);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-follow="otto_b"/);
    expect(html).not.toContain("Show more");
  });

  it("offers the next page only when there is one", () => {
    expect(draw(<EveryoneOnHalation start={{ people, more: true }} />)).toContain("Show more");
  });
});

describe("EveryoneList", () => {
  it("never offers more where it is only the newest few", () => {
    expect(draw(<EveryoneList start={{ people, more: true }} label="On Halation" />)).not.toContain("Show more");
  });
});

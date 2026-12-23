import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TMDB_PHOTO_SIZE, TMDB_PHOTO_SIZE_SMALL } from "@/lib/config";
import { FilmCast } from "./film-cast";
import { PersonPhoto } from "./person-photo";

// There is no Next.js here, so its image and link are a plain <img> and <a> that keep what they were given.
vi.mock("next/image", () => ({
  default: ({ src, alt, sizes, loading }: { src: string; alt: string; sizes: string; loading: "lazy" | "eager" }) => (
    // eslint-disable-next-line @next/next/no-img-element -- a stand-in for the real component, in a test.
    <img src={src} alt={alt} sizes={sizes} loading={loading} />
  ),
}));
vi.mock("next/link", () => ({
  default: ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

describe("PersonPhoto", () => {
  it("shows the person's initials, and no image at all, when TMDB has no photo", () => {
    const html = renderToStaticMarkup(<PersonPhoto name="Marlon Brando" sizes="44px" nameBeside />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<svg");
    expect(html).toContain(">MB<");
    // The name is beside it, so the letters are not read out.
    expect(html).toContain('aria-hidden="true"');
  });

  it("draws the initials in the same box as a photo", () => {
    const boxOf = (html: string) => /^<span[^>]*class="([^"]*)"/.exec(html)?.[1];
    const without = boxOf(renderToStaticMarkup(<PersonPhoto name="Marlon Brando" sizes="44px" nameBeside />));
    expect(without).toContain("aspect-[2/3]");
    expect(without).toBe(boxOf(renderToStaticMarkup(<PersonPhoto name="Marlon Brando" photoPath="/mb.jpg" sizes="44px" nameBeside />)));
  });

  it("names the person when their name is not beside it, with or without a photo", () => {
    expect(renderToStaticMarkup(<PersonPhoto name="Marlon Brando" sizes="44px" />)).toContain('role="img" aria-label="Marlon Brando"');
    expect(renderToStaticMarkup(<PersonPhoto name="Marlon Brando" photoPath="/mb.jpg" sizes="44px" />)).toContain('alt="Marlon Brando"');
  });

  it("gives a photo an empty alt text when the name is beside it", () => {
    expect(renderToStaticMarkup(<PersonPhoto name="Marlon Brando" photoPath="/mb.jpg" sizes="44px" nameBeside />)).toContain('alt=""');
  });

  it("asks TMDB for the smaller size only for a small photo, and loads a photo late unless told it is at the top", () => {
    const usual = renderToStaticMarkup(<PersonPhoto name="Marlon Brando" photoPath="/mb.jpg" sizes="100px" nameBeside />);
    expect(usual).toContain(`https://image.tmdb.org/t/p/${TMDB_PHOTO_SIZE}/mb.jpg`);
    expect(usual).toContain('loading="lazy"');

    const small = renderToStaticMarkup(<PersonPhoto name="Marlon Brando" photoPath="/mb.jpg" sizes="28px" small nameBeside eager />);
    expect(small).toContain(`https://image.tmdb.org/t/p/${TMDB_PHOTO_SIZE_SMALL}/mb.jpg`);
    expect(small).toContain('loading="eager"');
  });
});

describe("FilmCast", () => {
  it("shows nothing, heading included, for a film with no cast", () => {
    expect(renderToStaticMarkup(<FilmCast cast={[]} />)).toBe("");
  });

  it("gives each person a photo or their initials, their name as a link to the films they acted in, and their character", () => {
    const html = renderToStaticMarkup(
      <FilmCast
        cast={[
          { id: 20, name: "Flo Lead", character: "The Engineer", photoPath: "/flo.jpg" },
          { id: 21, name: "Gus Second", character: "" },
        ]}
      />,
    );
    expect(html).toContain('href="/crew/20?job=acting"');
    expect(html).toContain("The Engineer");
    expect(html).toContain(`https://image.tmdb.org/t/p/${TMDB_PHOTO_SIZE}/flo.jpg`);
    expect(html).toContain('href="/crew/21?job=acting"');
    expect(html).toContain(">GS<");
    expect(html.match(/<img/g)).toHaveLength(1);
  });

  it("shows a film saved when cast were only names: initials and names, with no links", () => {
    const html = renderToStaticMarkup(
      <FilmCast
        cast={[
          { name: "Flo Lead", character: "" },
          { name: "Flo Lead", character: "" },
        ]}
      />,
    );
    expect(html).not.toContain("<a");
    expect(html).not.toContain("<img");
    expect(html.match(/>FL</g)).toHaveLength(2);
    expect(html.match(/>Flo Lead</g)).toHaveLength(2);
  });
});

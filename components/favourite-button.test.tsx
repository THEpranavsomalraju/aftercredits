import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FavouriteButton } from "./favourite-button";

// Drawn on the server, the favourites have not been read: that is what a browser shows until they have.
describe("FavouriteButton before the favourites have been read", () => {
  const html = renderToStaticMarkup(<FavouriteButton film={{ filmId: "tmdb-985001", tmdbId: 985_001, title: "A Film Kept Everywhere", inCatalogue: true }} />);

  it("takes no press, because it is not known yet whether a press adds the film or takes it out", () => {
    expect(html).toMatch(/<button[^>]* disabled=""/);
  });

  it("keeps its plain name and shows no words", () => {
    expect(html).toContain('aria-label="Add to favourites"');
    expect(html).toContain("invisible");
  });
});

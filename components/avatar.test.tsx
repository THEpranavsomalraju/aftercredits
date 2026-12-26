import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Avatar } from "./avatar";

describe("Avatar", () => {
  it("is the person's initial, and no image at all, when they have no picture", () => {
    const html = renderToStaticMarkup(<Avatar name="mara lindqvist" />);
    expect(html).not.toContain("<img");
    expect(html).toContain(">M<");
    expect(html).toContain('aria-hidden="true"');
  });

  it("draws the picture over the initial, so the initial shows until the picture is there and when it does not come", () => {
    const html = renderToStaticMarkup(<Avatar name="Mara Lindqvist" picture="/api/v1/people/mara_l/picture?v=aaaaaaaaaaaaaaaa" />);
    expect(html).toContain(">M<");
    expect(html).toContain('<img src="/api/v1/people/mara_l/picture?v=aaaaaaaaaaaaaaaa" alt=""');
    // The name is always written beside it, so neither is read out twice.
    expect(html).toContain('aria-hidden="true"');
  });

  it("is one size with or without a picture, so nothing moves when one arrives", () => {
    // The first <span> is the circle. With a picture, React may write a line before it that asks for the file early.
    const boxOf = (html: string) => /<span[^>]*class="([^"]*)"/.exec(html)?.[1];
    for (const size of ["small", "medium", "large", "mark"] as const) {
      const without = boxOf(renderToStaticMarkup(<Avatar name="Mara" size={size} />));
      expect(without).toMatch(/size-/);
      expect(boxOf(renderToStaticMarkup(<Avatar name="Mara" size={size} picture="/p?v=1" />))).toBe(without);
    }
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Biography } from "./biography";

it("shows the start with a closed More button, and keeps the rest back", () => {
  const html = renderToStaticMarkup(<Biography start="Ann Lens is a French cinematographer." rest=" She lives in Lyon." midSentence={false} />);
  expect(html).toContain(">Ann Lens is a French cinematographer.</p>");
  expect(html).not.toContain("Lyon");
  expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>More<\/button>/);
});

it("ends a start that stops inside a sentence with an ellipsis", () => {
  expect(renderToStaticMarkup(<Biography start="Ann Lens is a French" rest=" cinematographer." midSentence />)).toContain(">Ann Lens is a French…</p>");
});

it("has no button when the whole biography is shown", () => {
  expect(renderToStaticMarkup(<Biography start="Ann Lens is a French cinematographer." rest="" midSentence={false} />)).not.toContain("<button");
});

it("draws the biography as text, never as HTML", () => {
  const html = renderToStaticMarkup(<Biography start={'<b>Ann</b> <img src="x">'} rest="" midSentence={false} />);
  expect(html).not.toContain("<b>");
  expect(html).not.toContain("<img");
  expect(html).toContain("&lt;b&gt;Ann&lt;/b&gt;");
});

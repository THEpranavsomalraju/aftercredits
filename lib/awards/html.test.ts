import { describe, expect, it } from "vitest";
import { HTML_TABLE_MAX_SPAN } from "@/lib/config";
import { decodeEntities, tableGrid, textOf, wikiTables } from "./html";

describe("decodeEntities", () => {
  it("turns the written characters back", () => {
    expect(decodeEntities("Sight &amp; Sound&#39;s &quot;Best&quot; &lt;b&gt;")).toBe(`Sight & Sound's "Best" <b>`);
    expect(decodeEntities("Am&#xE9;lie &ndash; 2001&nbsp;film")).toBe("Amélie – 2001 film");
  });

  it("leaves one it does not know as written", () => {
    expect(decodeEntities("&bogus; &#0; &#x110000;")).toBe("&bogus; &#0; &#x110000;");
  });
});

describe("textOf", () => {
  it("gives the words a reader sees, on one line", () => {
    expect(textOf(`<a href="/wiki/Greta_Gerwig" title="Greta Gerwig">Greta\n  Gerwig</a> `)).toBe("Greta Gerwig");
  });

  it("leaves out footnote marks, styles and hidden text", () => {
    expect(textOf(`Won<sup class="reference"><a href="#cite_note-12">[12]</a></sup>`)).toBe("Won");
    expect(textOf(`<style data-mw-deduplicate="x">.a{color:red}</style>March 4, 2018`)).toBe("March 4, 2018");
    expect(textOf(`Won<span style="display:none">sort key</span> (shared)`)).toBe("Won (shared)");
  });

  it("stops hidden text at the first closing span, so a hidden span with a span inside leaves its tail", () => {
    // Wikipedia hides a release date this way. firstRelease() in wikipedia.ts expects the ")" left over.
    expect(textOf(`August 4, 1954<span style="display:none"> (<span class="bday">1954-08-04</span>)</span> (NYC)`)).toBe(
      "August 4, 1954) (NYC)",
    );
  });

  it("reads past a > inside a quoted attribute", () => {
    expect(textOf(`<span data-mw='{"html":"<i>a > b</i>"}' title="x > y">Won</span>`)).toBe("Won");
  });

  it("puts a break between lines and list entries, and none at the end", () => {
    expect(textOf("Ewa Braun<br>Allan Starski")).toBe("Ewa Braun; Allan Starski");
    expect(textOf("<ul><li>Joel Coen</li><li>Ethan Coen</li></ul>")).toBe("Joel Coen; Ethan Coen");
  });

  it("drops the characters that take no space", () => {
    expect(textOf("Frances McDormand\u2063")).toBe("Frances McDormand");
  });

  it("never gives HTML back", () => {
    expect(textOf(`<script>alert(1)</script><img src=x onerror="alert(1)">Won`)).not.toMatch(/[<>]/);
  });
});

describe("tableGrid", () => {
  const texts = (html: string) => tableGrid(html).map((row) => row.map((cell) => (cell ? textOf(cell.html) : undefined)));

  it("gives the rows and cells of a plain table, and says which cells are headings", () => {
    const grid = tableGrid("<table><tr><th>Award</th><th>Result</th></tr><tr><td>Golden Lion</td><td>Won</td></tr></table>");
    expect(grid.map((row) => row.map((cell) => cell?.heading))).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(grid[1][0]?.html).toBe("Golden Lion");
  });

  it("repeats a cell that spans rows into every row it covers", () => {
    const table = `<table>
      <tr><td rowspan="2">Academy Awards</td><td>Best Picture</td><td rowspan=2>Nominated</td></tr>
      <tr><td>Best Director</td></tr>
      <tr><td>Cannes</td><td>Palme d'Or</td><td>Won</td></tr></table>`;
    expect(texts(table)).toEqual([
      ["Academy Awards", "Best Picture", "Nominated"],
      ["Academy Awards", "Best Director", "Nominated"],
      ["Cannes", "Palme d'Or", "Won"],
    ]);
  });

  it("repeats a cell that spans columns into every column it covers", () => {
    expect(texts(`<table><tr><th colspan="3">Academy Awards</th></tr><tr><td>a</td><td colspan='2'>b</td></tr></table>`)).toEqual([
      ["Academy Awards", "Academy Awards", "Academy Awards"],
      ["a", "b", "b"],
    ]);
  });

  it("does not let a span run past the end of the table", () => {
    expect(texts(`<table><tr><td rowspan="9">a</td><td>b</td></tr><tr><td>c</td></tr></table>`)).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
  });

  it("reads an odd span as one", () => {
    const huge = HTML_TABLE_MAX_SPAN + 1;
    expect(texts(`<table><tr><td colspan="${huge}">a</td><td colspan="0">b</td><td rowspan="x">c</td></tr></table>`)).toEqual([["a", "b", "c"]]);
  });

  it("reads a cell whose attributes have a > in them", () => {
    expect(texts(`<table><tr><td data-mw='{"a":"<b>x</b>"}' rowspan="2">a</td><td>b</td></tr><tr><td>c</td></tr></table>`)).toEqual([
      ["a", "b"],
      ["a", "c"],
    ]);
  });

  it("gives nothing for text with no rows", () => {
    expect(tableGrid("no table here")).toEqual([]);
  });
});

describe("wikiTables", () => {
  it("gives only the tables marked as data tables", () => {
    const html = `<table class="infobox"><tr><td>x</td></tr></table>
      <table class="wikitable sortable"><tr><td>one</td></tr></table>
      <table class="plainrowheaders wikitable"><tr><td>two</td></tr></table>`;
    expect(wikiTables(html).map(textOf)).toEqual(["one", "two"]);
  });

  it("leaves out a table with another table inside it", () => {
    const html = `<table class="wikitable"><tr><td><table><tr><td>inner</td></tr></table></td></tr></table>`;
    expect(wikiTables(html)).toEqual([]);
  });
});

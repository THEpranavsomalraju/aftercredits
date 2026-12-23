import { HTML_TABLE_MAX_SPAN } from "@/lib/config";

// Reads text and tables out of a web page's HTML, for the Wikipedia pages in wikipedia.ts.
// It is strict on purpose: anything it does not understand becomes nothing, never a guess.
// Nothing read here is ever put back on a page as HTML. It all becomes plain text.

// One HTML tag. A ">" inside a quoted attribute does not end the tag, and Wikipedia's attributes have many.
const TAG = `<(?:[^>"']|"[^"]*"|'[^']*')*>`;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—" };

/** Turns "&amp;" and "&#39;" back into the characters they stand for. One it does not know stays as written. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (written, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? written;
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : written;
  });
}

/**
 * The words a reader sees in a piece of HTML, on one line.
 * Footnote marks ("[12]"), styles and text hidden from readers are left out. A line break becomes "; ".
 */
export function textOf(html: string): string {
  const visible = html
    .replace(/<(style|sup)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<span\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/span>/gi, "")
    .replace(/<br\b[^>]*>|<\/li>|<\/p>/gi, "; ")
    .replace(new RegExp(TAG, "g"), "");
  return decodeEntities(visible)
    // Characters that take no space and show nothing, which some tables have at the end of every cell.
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    .replace(/(\s*;)+\s*$/, "")
    .trim();
}

/** One cell of a table: its HTML, and whether it is a heading cell. */
export type Cell = { html: string; heading: boolean };

/**
 * A table as rows of cells, with every cell that spans several rows or columns repeated into each place
 * it covers, so the same column is the same thing on every row. A place no cell covers is undefined.
 */
export function tableGrid(tableHtml: string): (Cell | undefined)[][] {
  const grid: (Cell | undefined)[][] = [];
  const rows = tableHtml.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? [];
  const cellPattern = new RegExp(`<(td|th)\\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\\s\\S]*?)</\\1>`, "gi");

  rows.forEach((rowHtml, rowIndex) => {
    const row = (grid[rowIndex] ??= []);
    let column = 0;
    for (const [, tag, attributes, html] of rowHtml.matchAll(cellPattern)) {
      // Step over the places a cell from a row above already covers.
      while (row[column] !== undefined) column++;
      const cell = { html, heading: tag.toLowerCase() === "th" };
      const down = spanOf(attributes, "rowspan");
      const across = spanOf(attributes, "colspan");
      for (let r = rowIndex; r < Math.min(rowIndex + down, rows.length); r++) {
        const covered = (grid[r] ??= []);
        for (let c = column; c < column + across; c++) covered[c] = cell;
      }
      column += across;
    }
  });
  return grid;
}

/** How many rows or columns a cell covers, from its attributes. 1 when it does not say, or says something odd. */
function spanOf(attributes: string, name: "rowspan" | "colspan"): number {
  const written = new RegExp(`\\b${name}\\s*=\\s*["']?(\\d+)`, "i").exec(attributes);
  const span = written ? Number(written[1]) : 1;
  return span >= 1 && span <= HTML_TABLE_MAX_SPAN ? span : 1;
}

/**
 * Every table on the page marked as one of Wikipedia's data tables ("wikitable").
 * A table with another table inside it is left out: its rows cannot be told apart safely.
 */
export function wikiTables(html: string): string[] {
  const tables = html.match(/<table\b[^>]*class="[^"]*\bwikitable\b[^"]*"[\s\S]*?<\/table>/gi) ?? [];
  return tables.filter((table) => !/<table\b/i.test(table.slice(1)));
}

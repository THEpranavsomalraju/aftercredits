// The colours of the lines on the "You on film" card. A line takes its film's poster colour, which is the
// accent already read from the poster (lib/tmdb/poster-color.ts). Everything here is a plain function.

/** A colour as red, green and blue, each from 0 to 255. */
export type Triple = [number, number, number];

/** The line of a black-and-white film. */
export const SILVER = "#d8d0c0";

/** The line of a film whose poster has no colour in it, or whose poster has not been read yet. */
export const GREY = "#8b9099";

/**
 * The colours the squares by the name are chosen from. A film's line keeps its own colour. The squares are the
 * three of these that the person's lines come closest to most often, so two near-identical reds count as one.
 */
const DRAWER: Triple[] = [
  "#8f2b25", "#b04a32", "#c9652a", "#b85c30", "#b98a2b", "#b08a3a", "#c9b184", "#7a7c3c",
  "#557a4e", "#2f6b4f", "#8c9a78", "#317c78", "#2a6f86", "#2f4f80", "#4a4f9a", "#7c8aa0",
  "#8894a0", "#7a3a66", "#5a3558", "#7a2238", "#b5606c", "#a05a34", "#7a563c", "#d8ccb0",
].map(fromHex);

export function fromHex(hex: string): Triple {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Triple;
}

export function toHex(colour: Triple): string {
  return "#" + colour.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("");
}

/** Hue from 0 to 360, saturation and lightness from 0 to 1. */
export function toHsl([r, g, b]: Triple): [number, number, number] {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const spread = max - min;
  if (spread === 0) return [0, 0, lightness];
  const hue = max === red ? ((green - blue) / spread + 6) % 6 : max === green ? (blue - red) / spread + 2 : (red - green) / spread + 4;
  return [hue * 60, spread / (1 - Math.abs(2 * lightness - 1)), lightness];
}

export function fromHsl(hue: number, saturation: number, lightness: number): Triple {
  const place = (n: number) => (n + hue / 30) % 12;
  const reach = saturation * Math.min(lightness, 1 - lightness);
  const part = (n: number) => Math.round(255 * (lightness - reach * Math.max(-1, Math.min(place(n) - 3, Math.min(9 - place(n), 1)))));
  return [part(0), part(8), part(4)];
}

/**
 * A poster colour as light through film. The hue is kept. The lightness is evened out, so that only the
 * person's rating sets how bright a line is, and a very vivid colour is calmed a little.
 */
export function lit(poster: string): string {
  const [hue, saturation, lightness] = toHsl(fromHex(poster));
  return toHex(fromHsl(hue, Math.min(saturation, 0.72), Math.min(0.62, Math.max(0.5, lightness))));
}

/** Which pass a line is printed in when the card is first drawn: 1 for warm colours, 2 for greens, 3 for cool ones. */
export function passOf(colour: string): 1 | 2 | 3 {
  const [hue] = toHsl(fromHex(colour));
  return hue < 70 || hue >= 320 ? 1 : hue < 170 ? 2 : 3;
}

/** The colour of the drawer that this colour is closest to. */
export function nearestInDrawer(colour: string): string {
  const [r, g, b] = fromHex(colour);
  const distance = (other: Triple) => (r - other[0]) ** 2 + (g - other[1]) ** 2 + (b - other[2]) ** 2;
  let best = DRAWER[0];
  for (const ink of DRAWER) if (distance(ink) < distance(best)) best = ink;
  return toHex(best);
}

function luminance(colour: Triple): number {
  const [red, green, blue] = colour.map((part) => {
    const share = part / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** How far apart two colours are in brightness, from 1 (the same) to 21 (black on white). The WCAG formula. */
export function contrast(a: Triple, b: Triple): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

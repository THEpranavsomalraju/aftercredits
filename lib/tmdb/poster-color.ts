import { ACCENT_SAMPLE_HEIGHT, ACCENT_SAMPLE_WIDTH, DEFAULT_ACCENT, TMDB_SWATCH_SIZE, TMDB_TIMEOUT_MS } from "@/lib/config";
import { liftAccent, strongestColor, type Rgb } from "@/lib/films/accent";
import { tmdbImageUrl } from "./client";

/**
 * A film's accent color, taken from its poster. Null when it cannot be worked out.
 *
 * It downloads a tiny copy of the poster and uses sharp to shrink it to a few
 * pixels, then picks the strongest color among them. sharp is the image
 * library Next.js already installs for its own image resizing. If it is
 * missing, or the download fails, the answer is null and the caller keeps the
 * color it had. A poster with no real color in it gets the fallback accent.
 * "timeoutMs" is the longest it waits for the poster.
 */
export async function posterAccent(posterPath: string, timeoutMs = TMDB_TIMEOUT_MS): Promise<string | null> {
  try {
    const { default: sharp } = await import("sharp");
    const response = await fetch(tmdbImageUrl(posterPath, TMDB_SWATCH_SIZE), {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;

    // Three numbers per pixel: red, green, blue.
    const values = await sharp(Buffer.from(await response.arrayBuffer()))
      .resize(ACCENT_SAMPLE_WIDTH, ACCENT_SAMPLE_HEIGHT, { fit: "fill" })
      .removeAlpha()
      .toColorspace("srgb")
      .raw()
      .toBuffer();

    const pixels: Rgb[] = [];
    for (let i = 0; i + 2 < values.length; i += 3) {
      pixels.push({ r: values[i], g: values[i + 1], b: values[i + 2] });
    }

    const color = strongestColor(pixels);
    return color ? liftAccent(color) : DEFAULT_ACCENT;
  } catch {
    return null;
  }
}

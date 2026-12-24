import type { Card } from "@/lib/card/card";
import { REVEAL_SLIT_POSTERS_AT_ONCE } from "@/lib/config";
import { mayAskForMore } from "./lanes";

// The posters the slit-scan's lanes are made of (#311). There can be hundreds, so they are fetched as plain bytes,
// a few at a time, the most visible first, and counted against a budget. The browser turns each into a picture off
// the main thread (createImageBitmap), so nothing stalls while they arrive.

const TMDB_IMAGES = "https://image.tmdb.org/t/p/";

/**
 * Posters already fetched, by address, so the ones fetched while the page was idle are not fetched again when the
 * reveal plays. They are kept as the bytes that came, which is a few thousand each, and let go after the reveal.
 */
const fetched = new Map<string, Promise<Blob | null>>();

function fetchBytes(address: string): Promise<Blob | null> {
  let waiting = fetched.get(address);
  if (!waiting) {
    // Asked for without cookies, in a way the graphics card may read the picture. TMDB's image server allows it.
    waiting = fetch(address, { mode: "cors", credentials: "omit" })
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => (blob && blob.type.startsWith("image/") ? blob : null))
      .catch(() => null);
    fetched.set(address, waiting);
  }
  return waiting;
}

/** The lanes' posters a reveal has, by the film's place in card.films. A film whose poster has not arrived, or never will, has none. */
export class LanePosters {
  private readonly ready = new Map<number, ImageBitmap>();
  private over = false;
  /** How many posters have been asked for, and how many bytes have arrived. */
  asked = 0;
  bytes = 0;
  /** Called as each poster becomes ready to draw. */
  onArrive: ((film: number) => void) | null = null;

  get(film: number): ImageBitmap | null {
    return this.ready.get(film) ?? null;
  }

  get count(): number {
    return this.ready.size;
  }

  /**
   * Fetches posters a few at a time, in the order given, until all have arrived or failed or the budget is spent.
   * A poster that fails is simply not there. With `decode` false they are only fetched, for later.
   */
  fetch(card: Card, wanted: { film: number; width: number }[], decode = true): Promise<void> {
    const queue = wanted.filter((one) => card.films[one.film].poster);
    const next = async (): Promise<void> => {
      for (let one = queue.shift(); one !== undefined; one = queue.shift()) {
        if (this.over || !mayAskForMore(this.asked, this.bytes)) return;
        this.asked++;
        const { film, width } = one;
        const blob = await fetchBytes(`${TMDB_IMAGES}w${width}${card.films[film].poster}`);
        if (!blob) continue;
        this.bytes += blob.size;
        if (!decode || this.over) continue;
        try {
          const bitmap = await createImageBitmap(blob);
          if (this.over) {
            bitmap.close();
            continue;
          }
          this.ready.set(film, bitmap);
          this.onArrive?.(film);
        } catch {
          // Bytes that are not a picture the browser can read. The lane is made without it.
        }
      }
    };
    return Promise.all(Array.from({ length: REVEAL_SLIT_POSTERS_AT_ONCE }, next)).then(() => undefined);
  }

  /** Lets every picture go, and the bytes kept for them. The browser's own cache still has them for "Play again". */
  dispose(): void {
    this.over = true;
    this.onArrive = null;
    for (const bitmap of this.ready.values()) bitmap.close();
    this.ready.clear();
    fetched.clear();
  }
}

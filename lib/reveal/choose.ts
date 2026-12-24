import { REVEAL_GIVE_UP_AFTER_SECONDS, REVEAL_ON_WIDE_SCREENS, REVEAL_SLIT_MIN_WIDTH, REVEAL_SLIT_SMALLEST_SHARE, REVEAL_SLOW_FRAME_MS } from "@/lib/config";

// Which reveal plays before the "You on film" card, if any (#287). Plain functions: what the screen can do is
// read in one place (readScreen) and handed in, so the choice can be tested without a browser.

/**
 * The slit-scan is drawn by the graphics card, for laptops and desktops, when REVEAL_ON_WIDE_SCREENS says so. The
 * contact sheet is for phones, and for wherever the slit-scan cannot run well.
 */
export type RevealKind = "slit" | "sheet";

/** What is known about the screen the reveal would play on. */
export type Screen = {
  /** The person has asked for less motion. */
  reducedMotion: boolean;
  /** How wide the window is, in pixels. */
  width: number;
  /** The main pointer is a finger. */
  coarsePointer: boolean;
  /** The browser can draw with WebGL2. */
  webgl2: boolean;
  /** WebGL2 is there, but drawn by the processor and not a graphics card. */
  softwareRendering: boolean;
};

/**
 * The reveal to play, or null for none. The first press plays one, and "Play again" plays one whenever it is
 * asked. With reduced motion there is never one: the card is simply there.
 */
export function chooseReveal(when: { seen: boolean; again: boolean }, screen: Screen): RevealKind | null {
  if (screen.reducedMotion) return null;
  if (when.seen && !when.again) return null;
  const phone = screen.coarsePointer || screen.width < REVEAL_SLIT_MIN_WIDTH;
  if (phone || !screen.webgl2 || screen.softwareRendering) return "sheet";
  // One value says which reveal wide screens get (REVEAL_ON_WIDE_SCREENS in lib/config.ts).
  return REVEAL_ON_WIDE_SCREENS;
}

/** True when the name a browser gives its WebGL renderer is one that draws on the processor. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

/** What this browser's screen can do. Asking for a WebGL2 context costs a few milliseconds, so it is asked once. */
let graphics: Pick<Screen, "webgl2" | "softwareRendering"> | null = null;
export function readScreen(): Screen {
  if (!graphics) {
    graphics = { webgl2: false, softwareRendering: false };
    try {
      const gl = document.createElement("canvas").getContext("webgl2");
      if (gl) {
        const names = gl.getExtension("WEBGL_debug_renderer_info");
        const renderer = String(names ? gl.getParameter(names.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
        graphics = { webgl2: true, softwareRendering: isSoftwareRenderer(renderer) };
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    } catch {
      // No WebGL2 here. The contact sheet needs none.
    }
  }
  return {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    width: window.innerWidth,
    coarsePointer: matchMedia("(pointer: coarse)").matches,
    ...graphics,
  };
}

/**
 * How the slit-scan is keeping up while it plays. `slow` is the share of recent frames that were slow, `share` is
 * how much of the screen's size the picture is drawn at, and `stuck` is how many seconds it has been slow at the
 * smallest size.
 */
export type Pace = { slow: number; share: number; stuck: number };

/**
 * The pace after one more frame that took `frameMs`. A slow machine gets a smaller picture, enlarged, before it
 * gets a slower one. When it is still slow at the smallest size for long enough, `giveUp` says to end on the card.
 */
export function paceAfter(pace: Pace, frameMs: number): Pace & { giveUp: boolean } {
  // A gap this long is a tab that was hidden, not a slow frame.
  if (frameMs <= 0 || frameMs > 250) return { ...pace, giveUp: false };
  const slow = pace.slow * 0.85 + (frameMs > REVEAL_SLOW_FRAME_MS ? 0.15 : 0);
  if (slow <= 0.55) return { slow, share: pace.share, stuck: 0, giveUp: false };
  if (pace.share > REVEAL_SLIT_SMALLEST_SHARE) return { slow: 0, share: Math.max(REVEAL_SLIT_SMALLEST_SHARE, pace.share * 0.7), stuck: 0, giveUp: false };
  const stuck = pace.stuck + frameMs / 1000;
  return { slow, share: pace.share, stuck, giveUp: stuck >= REVEAL_GIVE_UP_AFTER_SECONDS };
}

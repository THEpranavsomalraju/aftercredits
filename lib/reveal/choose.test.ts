import { describe, expect, it } from "vitest";
import { REVEAL_GIVE_UP_AFTER_SECONDS, REVEAL_ON_WIDE_SCREENS, REVEAL_SLIT_MIN_WIDTH, REVEAL_SLIT_SMALLEST_SHARE, REVEAL_SLOW_FRAME_MS } from "@/lib/config";
import { chooseReveal, isSoftwareRenderer, paceAfter, type Pace, type Screen } from "./choose";

const laptop: Screen = { reducedMotion: false, width: 1440, coarsePointer: false, webgl2: true, softwareRendering: false };
const phone: Screen = { reducedMotion: false, width: 390, coarsePointer: true, webgl2: true, softwareRendering: false };
const first = { seen: false, again: false };

describe("which reveal plays", () => {
  it("is on a laptop whatever REVEAL_ON_WIDE_SCREENS says, and the contact sheet on a phone, the first time", () => {
    expect(chooseReveal(first, laptop)).toBe(REVEAL_ON_WIDE_SCREENS);
    expect(chooseReveal(first, phone)).toBe("sheet");
  });

  it("is none on every later press, and the card opens at once", () => {
    expect(chooseReveal({ seen: true, again: false }, laptop)).toBeNull();
    expect(chooseReveal({ seen: true, again: false }, phone)).toBeNull();
  });

  it("plays again whenever it is asked, seen or not", () => {
    expect(chooseReveal({ seen: true, again: true }, laptop)).toBe(REVEAL_ON_WIDE_SCREENS);
    expect(chooseReveal({ seen: true, again: true }, phone)).toBe("sheet");
    expect(chooseReveal({ seen: false, again: true }, laptop)).toBe(REVEAL_ON_WIDE_SCREENS);
  });

  it("is none with reduced motion, first time or asked again", () => {
    for (const screen of [laptop, phone]) {
      expect(chooseReveal(first, { ...screen, reducedMotion: true })).toBeNull();
      expect(chooseReveal({ seen: true, again: true }, { ...screen, reducedMotion: true })).toBeNull();
    }
  });

  it("falls back to the contact sheet wherever the slit-scan cannot run well", () => {
    expect(chooseReveal(first, { ...laptop, webgl2: false })).toBe("sheet");
    expect(chooseReveal(first, { ...laptop, softwareRendering: true })).toBe("sheet");
    // A touch screen as wide as a laptop, and a narrow window on a laptop.
    expect(chooseReveal(first, { ...laptop, coarsePointer: true })).toBe("sheet");
    expect(chooseReveal(first, { ...laptop, width: REVEAL_SLIT_MIN_WIDTH - 1 })).toBe("sheet");
    expect(chooseReveal(first, { ...laptop, width: REVEAL_SLIT_MIN_WIDTH })).toBe(REVEAL_ON_WIDE_SCREENS);
  });

  it("knows a renderer that draws on the processor by its name", () => {
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)")).toBe(true);
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Microsoft Basic Render Driver")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)")).toBe(false);
    expect(isSoftwareRenderer("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0)")).toBe(false);
  });
});

describe("keeping pace while the slit-scan plays", () => {
  const run = (pace: Pace, frameMs: number, frames: number) => {
    let now = { ...pace, giveUp: false };
    for (let n = 0; n < frames && !now.giveUp; n++) now = paceAfter(now, frameMs);
    return now;
  };
  const fresh: Pace = { slow: 0, share: 1, stuck: 0 };

  it("leaves a picture that keeps up alone", () => {
    expect(run(fresh, 16.7, 600)).toEqual({ slow: 0, share: 1, stuck: 0, giveUp: false });
  });

  it("does not mind one slow frame", () => {
    const after = paceAfter(run(fresh, 16.7, 30), 60);
    expect(after.share).toBe(1);
    expect(after.giveUp).toBe(false);
  });

  it("makes the picture smaller when most frames are slow, before anything else", () => {
    const after = run(fresh, REVEAL_SLOW_FRAME_MS + 12, 8);
    expect(after.share).toBeLessThan(1);
    expect(after.share).toBeGreaterThanOrEqual(REVEAL_SLIT_SMALLEST_SHARE);
    expect(after.giveUp).toBe(false);
  });

  it("never makes it smaller than the smallest size, and gives up when it stays slow there", () => {
    const after = run(fresh, 50, 400);
    expect(after.share).toBe(REVEAL_SLIT_SMALLEST_SHARE);
    expect(after.giveUp).toBe(true);
    expect(after.stuck).toBeGreaterThanOrEqual(REVEAL_GIVE_UP_AFTER_SECONDS);
  });

  it("forgets being stuck once the frames are quick again", () => {
    const small: Pace = { slow: 0.9, share: REVEAL_SLIT_SMALLEST_SHARE, stuck: REVEAL_GIVE_UP_AFTER_SECONDS / 2 };
    expect(run(small, 12, 30).stuck).toBe(0);
  });

  it("takes a long gap for a hidden tab, not a slow frame", () => {
    expect(paceAfter({ slow: 0.5, share: 1, stuck: 0 }, 4000)).toEqual({ slow: 0.5, share: 1, stuck: 0, giveUp: false });
  });
});

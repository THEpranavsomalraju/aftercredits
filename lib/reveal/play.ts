import type { Card } from "@/lib/card/card";
import type { Faces, Palette } from "@/lib/card/draw";
import type { Layout } from "@/lib/card/layout";
import { REVEAL_POSTER_WAIT_MS, REVEAL_SETTLE_SECONDS } from "@/lib/config";
import { pageScale } from "@/lib/page-scale";
import type { RevealKind } from "./choose";
import { LanePosters } from "./lane-posters";
import { decadesOf, inOut, Posters, sceneOf, seg, type Outline, type Scene } from "./scene";
import { makeSheet, sheetPosters, type Reveal } from "./sheet";
import { sheetGrid } from "./sheet-grid";
import { makeSlit, slitLanePosters, slitPosters } from "./slit";

// Plays a reveal over the card and ends exactly on it (#287). The reveal is drawn on canvases that cover the
// screen. Its last part is the paper unfolding around the print: this sets --yof-p on the card's section, and
// app/globals.css (.yof-settling) does the unfolding.

/** A screen narrower than this is laid out as a phone's: the words smaller, the sheet to the edges. */
const PHONE_UNDER = 600;
/** The canvases are never drawn with more than this many of their pixels to one of the screen's. */
const DENSEST = 2;

/** What the reveal is played on, and the card it ends on. */
export type Theatre = {
  /** Covers the screen. The canvases fill it. */
  root: HTMLElement;
  /** The dark of the room, which lifts as the card comes up. */
  room: HTMLElement;
  /** From the bottom up: what stands behind the planes of light, the planes themselves, and everything else. */
  back: HTMLCanvasElement;
  gl: HTMLCanvasElement;
  front: HTMLCanvasElement;
  card: Card;
  layout: Layout;
  palette: Palette;
  faces: Faces;
  /** The card's section, the strip on it, and the canvas the strip is drawn on. */
  section: HTMLElement;
  strip: HTMLElement;
  print: HTMLCanvasElement;
};

export type Playing = {
  /** Ends the reveal now, on the card. */
  skip: () => void;
  /** Stops everything and puts the card back as it was, when the window closes under the reveal. */
  stop: () => void;
};

function outlineOf(card: Card): Outline {
  const W = window.innerWidth;
  return { W, H: window.innerHeight, dpr: Math.min(window.devicePixelRatio || 1, DENSEST), phone: W < PHONE_UNDER, scale: pageScale(), card, decades: decadesOf(card) };
}

/** Fetches the posters a reveal will want while the page has nothing else to do, so the reveal does not wait for them. */
export function preloadPosters(card: Card, kind: RevealKind): void {
  const outline = outlineOf(card);
  void new Posters().fetch(card, kind === "slit" ? slitPosters(outline) : sheetPosters(outline));
  // The slit-scan's lanes are posters too. They are only fetched here, and made into pictures when the reveal plays.
  if (kind === "slit") void new LanePosters().fetch(card, slitLanePosters(outline), false);
}

const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Plays the reveal. `onStart` is called when it begins to move, with the reveal that is really playing: the
 * contact sheet when the slit-scan was asked for and cannot run well here. `onEnd` is called once, when it is
 * over, however it ended.
 */
export function play(theatre: Theatre, wanted: RevealKind, onStart: (kind: RevealKind) => void, onEnd: () => void): Playing {
  const { root, room, section } = theatre;
  let frame = 0;
  let ended = false;
  let reveal: Reveal | null = null;
  let fading: ReturnType<typeof setTimeout> | undefined;

  /** The paper around the print: p is 0 before it starts to unfold, and 1 when the card is whole. */
  const settle = (p: number) => {
    section.classList.add("yof-settling");
    section.style.setProperty("--yof-p", p.toFixed(4));
    section.style.setProperty("--yof-e", inOut(p).toFixed(4));
    room.style.opacity = String(1 - seg(p, 0, 0.3));
    // By now the canvases show only the card's own strip, exactly over it, so they can go without a trace. They
    // go only once the dark of the room has gone from over the card, or the strip would dim between the two.
    const canvases = String(1 - seg(p, 0.3, 0.55));
    theatre.back.style.opacity = theatre.gl.style.opacity = theatre.front.style.opacity = canvases;
  };
  const uncover = () => {
    section.classList.remove("yof-settling");
    section.style.removeProperty("--yof-p");
    section.style.removeProperty("--yof-e");
  };
  const end = (fade: boolean) => {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", skip);
    uncover();
    const done = () => {
      reveal?.dispose();
      onEnd();
    };
    if (!fade) return done();
    // Skipped part way: the card is whole under the reveal, and the reveal fades off it.
    root.style.opacity = "0";
    fading = setTimeout(done, 220);
  };
  function skip() {
    end(true);
  }
  window.addEventListener("resize", skip);
  settle(0);

  void (async () => {
    // Everything is measured on the screen, in its own pixels, so the page's enlarging and the browser's zoom are counted.
    const box = root.getBoundingClientRect();
    const [W, H] = [box.width, box.height];
    const dpr = Math.min(window.devicePixelRatio || 1, DENSEST);
    const contexts = [theatre.back, theatre.front].map((canvas) => {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const ctx = canvas.getContext("2d");
      ctx?.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
      return ctx;
    });
    const front = contexts[1];
    if (!front || W < 1 || H < 1) return end(false);
    const stripNow = () => {
      const strip = theatre.strip.getBoundingClientRect();
      const here = root.getBoundingClientRect();
      return { x: strip.left - here.left, y: strip.top - here.top, w: strip.width, h: strip.height };
    };
    const posters = new Posters();
    const scene: Scene = {
      W,
      H,
      dpr,
      phone: W < PHONE_UNDER,
      scale: pageScale(),
      card: theatre.card,
      layout: theatre.layout,
      palette: theatre.palette,
      faces: theatre.faces,
      F: stripNow(),
      print: theatre.print,
      posters,
      ...sceneOf(theatre.card, theatre.layout, theatre.palette),
    };

    let kind = wanted;
    if (kind === "slit") {
      // The poster the slit-scan starts from, and the posters its lanes are made of. Usually they were fetched while
      // the page was idle. It waits for them only so long, and then starts with what it has: the lanes are not in
      // sight for the first few seconds, and a poster that comes after that comes up over the lane that stood in.
      const lanes = new LanePosters();
      const wait = later(REVEAL_POSTER_WAIT_MS);
      // The one poster goes first, so on a slow line the lanes' posters do not hold it up.
      const first = posters.fetch(scene.card, slitPosters(scene));
      const fetching = Promise.race([first, wait]).then(() => lanes.fetch(scene.card, slitLanePosters(scene)));
      await Promise.race([Promise.all([first, fetching]), wait]);
      const made = ended ? null : await makeSlit(scene, { gl: theatre.gl, back: theatre.back }, lanes, () => end(true)).catch(() => null);
      if (ended) {
        if (made) made.dispose();
        else lanes.dispose();
        return;
      }
      reveal = made;
      if (!reveal) {
        lanes.dispose();
        kind = "sheet";
      }
    }
    if (kind === "sheet") {
      const fetching = posters.fetch(scene.card, sheetPosters(scene));
      // A sheet of very many frames is drawn once, before it plays, so its posters have to be there. Any other
      // sheet starts at once, and a poster that arrives late develops in its frame when it comes.
      const grid = sheetGrid(scene.card.films.length, scene.decades.length, { width: W, height: H, phone: scene.phone, scale: scene.scale });
      if (grid.many && grid.posters) await Promise.race([fetching, later(REVEAL_POSTER_WAIT_MS)]);
      if (ended) return;
      reveal = makeSheet(scene);
    }
    if (!reveal) return end(false);
    const playing = reveal;
    const settleFrom = playing.seconds - REVEAL_SETTLE_SECONDS;
    const draw = (t: number) => {
      scene.F = stripNow();
      front.clearRect(0, 0, W, H);
      playing.render(front, t, scene);
      settle(seg(t, settleFrom, playing.seconds));
    };

    root.dataset.reveal = kind;
    onStart(kind);
    const began = performance.now();
    const tick = (now: number) => {
      if (ended) return;
      const t = (now - began) / 1000;
      if (t >= playing.seconds) return end(false);
      try {
        draw(t);
      } catch (error) {
        // A reveal that cannot draw must never keep the card from showing.
        console.error(error);
        return end(true);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    // While the site is being worked on, one moment of the reveal can be held still and looked at.
    if (process.env.NODE_ENV !== "production") {
      (window as unknown as { __reveal?: object }).__reveal = {
        kind,
        seconds: playing.seconds,
        seek: (t: number) => {
          cancelAnimationFrame(frame);
          draw(t);
        },
        finish: () => end(false),
      };
    }
  })().catch((error) => {
    console.error(error);
    end(true);
  });

  return {
    skip,
    stop: () => {
      clearTimeout(fading);
      if (ended) return;
      ended = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", skip);
      uncover();
      reveal?.dispose();
    },
  };
}

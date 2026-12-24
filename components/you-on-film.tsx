"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/button";
import { APP_NAME, CARD_LIGHT_REACH, CARD_PICTURE_FILE_NAME, CARD_PICTURE_HEIGHT, CARD_PICTURE_WIDTH } from "@/lib/config";
import type { Card } from "@/lib/card/card";
import { drawHalation, drawPicture, drawPrint, HALO_HEIGHT, HALO_WIDTH, paletteFrom, PRINT_HEIGHT, PRINT_WIDTH, type Faces, type Palette } from "@/lib/card/draw";
import { CardDidNotDraw } from "@/components/card-did-not-draw";
import { LeftOutOnError } from "@/components/left-out-on-error";
import { filmAt, keyLines, layoutFront, type Layout, type Measure } from "@/lib/card/layout";
import { openDecade, openMetrics, smallType, type OpenDecade, type OpenLine } from "@/lib/card/open";
import { aboutFilm } from "@/lib/card/words";
import { formatCount } from "@/lib/format";
import { useMyLogs } from "@/lib/logs/use-my-logs";

type YouOnFilmProps = {
  card: Card;
  /** The card for the saved picture, when private logs are left out of it. Null when it is `card`, or there is none. */
  still: Card | null;
  /** True when the saved picture is `card` itself. */
  stillIsCard: boolean;
  /** True when the card is of the made-up log a laptop shows. It then steps aside for a log the browser keeps. */
  standIn: boolean;
  /** How the card is placed in what holds it. Without one it stands under what is above it on a page. */
  className?: string;
  /**
   * True while something plays over the card (the first-time reveal, components/me-on-film-reveal.tsx). The light
   * stays off until it is over, and then passes once across the print.
   */
  covered?: boolean;
  /** Called once the card is laid out and its strip is drawn, with what the reveal needs to end exactly on it. */
  onPrinted?: (printed: PrintedCard) => void;
  /** What "Play again" does. Without it there is no such button. */
  onPlayAgain?: () => void;
  /** Called when the card could not be drawn and one line stands in its place, for whatever was waiting on it. */
  onCannotDraw?: () => void;
};

/** The card as it stands on the screen, for whatever is drawn over it. */
export type PrintedCard = {
  card: Card;
  layout: Layout;
  palette: Palette;
  faces: Faces;
  /** The whole card, the dark zone of its front, the strip in it, and the canvas the strip is drawn on. */
  stage: HTMLElement;
  zone: HTMLElement;
  strip: HTMLElement;
  print: HTMLCanvasElement;
};

/**
 * "You on film": one card printed from the person's whole log, on their own profile.
 *
 * The front is a strip of film with one line of light a film, in order of release. At rest no line glows. The
 * person's light (the pointer, a finger, or the arrow keys) brings out halation on the lines near it, and names
 * the film under it in the fixed line below. A decade opens to fill the strip. The back has every finding with
 * its proof.
 * The card is worked out on the server (lib/card). This only lays it out, draws it and moves the light.
 */
export function YouOnFilm({ standIn, onCannotDraw, ...props }: YouOnFilmProps) {
  const { own, ready } = useMyLogs();
  // Counts how many times "Try again" was pressed. Each one draws the card afresh.
  const [tries, setTries] = useState(0);
  // The made-up log's card is only for a browser that keeps no log of its own.
  if (standIn && (!ready || own)) return null;
  // The card is a drawing. If it cannot be made, one line stands in its place and everything around it still shows.
  return (
    <LeftOutOnError key={tries} onError={onCannotDraw} instead={<CardDidNotDraw place="window" onTryAgain={() => setTries(tries + 1)} />}>
      <CardOnPage {...props} />
    </LeftOutOnError>
  );
}

/** Where the light rests when no pointer is near: upper left, as a share of the card's width and height. */
const REST = { x: 0.3, y: 0.22 };
/** The most the card leans toward the light, in degrees. */
const TILT_MOST = 8;
/** After a reveal the light passes once across the print, taking this long. */
const PASS_MS = 1500;
/** How long the card waits for its colours when the page's styles have not arrived, and how often it looks. */
const COLOURS_WAIT_MS = 1500;
const COLOURS_LOOK_MS = 100;
/** How long a decade takes to close. A little longer than the transition in app/globals.css. */
const CLOSE_MS = 680;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function subscribeToMotion(onChange: () => void) {
  const query = matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True when the person has asked for less motion. The card is then the finished, lit still. */
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotion,
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** The line under the strip when no film is pointed at. */
function hint(isOpen: boolean): string {
  if (isOpen) return "Brighter is rated higher. Point at a line for the rest.";
  return matchMedia("(hover: none)").matches ? "Drag to read a line. Tap a decade to open it." : "Point at a line to read it. Pick a decade to open it.";
}

/** What is needed to lay out and draw, once the browser has the card's fonts. */
type Tools = { widthIn: (font: string, text: string) => number; faces: Faces; palette: Palette; leadLines: (text: string) => string[] };

/** The light as the rest of the card can move it. */
type Light = { aim: (x: number, y: number) => void; rest: () => void };

function CardOnPage({ card, still, stillIsCard, className = "mt-14", covered = false, onPrinted, onPlayAgain }: Omit<YouOnFilmProps, "standIn" | "onCannotDraw">) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLCanvasElement>(null);
  const haloRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const tickRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLParagraphElement>(null);
  const light = useRef<Light | null>(null);
  /** The film being read, by its place in card.films. -1 for none. */
  const reading = useRef(-1);
  const pressedAt = useRef<number | null>(null);

  const reduced = useReducedMotion();
  const [tools, setTools] = useState<Tools | null>(null);
  /** How wide the card is on the screen, in the page's own pixels. Its small type and an opened decade go by it. */
  const [cardWidth, setCardWidth] = useState(0);
  const small = smallType(cardWidth);
  const measure = useMemo<Measure | null>(() => tools && ((text) => tools.widthIn(`500 ${small * 10}px ${tools.faces.sans}`, text)), [tools, small]);
  const measured = cardWidth > 0;
  const layout = useMemo(() => (measure && measured ? layoutFront(card, measure) : null), [card, measure, measured]);
  const lead = useMemo(() => (tools && card.front[0] ? tools.leadLines(card.front[0]) : card.front.slice(0, 1)), [tools, card]);
  /** The decade that is open, if any. While it closes it is still here, so its lines can travel back. */
  const [open, setOpen] = useState<{ unit: number; decade: OpenDecade; animate: boolean } | null>(null);
  const [closing, setClosing] = useState(false);
  /** Which lines of the open decade are in view: "1 to 12 of 106", and the year mark they start under. */
  const [inView, setInView] = useState<{ from: number; to: number; jump: number } | null>(null);
  const [turned, setTurned] = useState(false);
  const [said, setSaid] = useState("");
  const [picture, setPicture] = useState<"saved" | "failed" | null>(null);
  /** Why the card cannot be drawn, once that is known. It is then thrown, and YouOnFilm puts one line in the card's place. */
  const [cannotDraw, setCannotDraw] = useState<string | null>(null);

  // Text is measured and drawn with whatever font is there at that moment, so wait for the faces, but not for ever.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let stopped = false;
    const style = getComputedStyle(stage);
    const token = (name: string) => style.getPropertyValue(`--print-${name}`).trim();
    const faces: Faces = { sans: style.fontFamily, serif: getComputedStyle(stage.querySelector(".yof-lead") ?? stage).fontFamily };
    const wanted = [`400 30px ${faces.sans}`, `500 30px ${faces.sans}`, `600 30px ${faces.sans}`, `700 30px ${faces.sans}`, `400 30px ${faces.serif}`];
    const fonts = Promise.race([
      Promise.all(wanted.map((face) => document.fonts.load(face))).catch(() => {}),
      new Promise((done) => setTimeout(done, 2500)),
    ]);
    let began = 0;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const withColours = () => {
      if (stopped) return;
      const ruler = document.createElement("canvas").getContext("2d");
      if (!ruler) return setCannotDraw("This browser gave the card no canvas to draw on.");
      // Colours that have not arrived are never drawn with. A page whose styles are late gets a moment, and then
      // the card is given up.
      const palette = paletteFrom(token);
      if (!palette) {
        if (performance.now() - began >= COLOURS_WAIT_MS) return setCannotDraw("The card's colours did not arrive.");
        waiting = setTimeout(withColours, COLOURS_LOOK_MS);
        return;
      }
      const widthIn = (font: string, text: string) => {
        ruler.font = font;
        return ruler.measureText(text).width / 10;
      };
      /** Breaks the leading sentence into two lines of about equal length when it does not fit on one. */
      const leadLines = (text: string): string[] => {
        const width = (line: string) => widthIn(`400 56px ${faces.serif}`, line);
        if (width(text) <= 90) return [text];
        const words = text.split(" ");
        let best: { pair: string[]; gap: number } | null = null;
        for (let at = 1; at < words.length; at++) {
          const pair = [words.slice(0, at).join(" "), words.slice(at).join(" ")];
          if (!pair.every((line) => width(line) <= 90)) continue;
          const gap = Math.abs(width(pair[0]) - width(pair[1]));
          if (!best || gap < best.gap) best = { pair, gap };
        }
        return best ? best.pair : [text];
      };
      setTools({ widthIn, faces, leadLines, palette });
    };
    void fonts.then(() => {
      began = performance.now();
      withColours();
    });
    return () => {
      stopped = true;
      clearTimeout(waiting);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const watcher = new ResizeObserver(() => setCardWidth(stage.offsetWidth));
    watcher.observe(stage);
    return () => watcher.disconnect();
  }, []);

  // Drawing: the strip as it is at rest, and on a canvas of its own the light its lines throw. With reduced motion
  // there is no light to move, so the card is the still the saved picture is: its five-star lines glow.
  useEffect(() => {
    const print = printRef.current;
    const halo = haloRef.current?.getContext("2d");
    const stage = stageRef.current;
    const strip = stripRef.current;
    const ctx = print?.getContext("2d");
    if (!layout || !tools || !print || !stage || !strip) return;
    if (!ctx || !halo) throw new Error("This browser gave the card no canvas to draw on.");
    drawPrint(ctx, card, layout, tools.palette);
    drawHalation(halo, card, layout, reduced ? "picture" : "light");
    if (readoutRef.current && reading.current < 0) readoutRef.current.textContent = hint(false);
    const zone = print.parentElement;
    if (zone) onPrinted?.({ card, layout, palette: tools.palette, faces: tools.faces, stage, zone, strip, print });
    // Only a new print is told of. A new function for onPrinted is the same listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card, layout, tools, reduced]);

  // The light. It follows the pointer while the pointer is near the card, or a finger while it is down, and the
  // card leans toward it on a soft spring. Halation shows only where it is: `--yof-on` is how much the light is on
  // the card at all, from 0 at rest to 1, and it eases both ways so nothing switches on or off.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || reduced || covered) return;
    const at = { x: REST.x, y: REST.y, vx: 0, vy: 0, tx: REST.x, ty: REST.y, on: 0, ton: 0, running: false };
    let stopped = false;
    /** Raised whenever the person moves the light, so the pass after a reveal gives way to them. */
    let moves = 0;
    const place = () => {
      stage.style.setProperty("--yof-gx", `${at.x * 100}%`);
      stage.style.setProperty("--yof-gy", `${at.y * 100}%`);
      // The strip's zone is the middle 54% of the card, under a 13% band.
      stage.style.setProperty("--yof-hx", `${at.x * 100}%`);
      stage.style.setProperty("--yof-hy", `${((at.y - 0.13) / 0.54) * 100}%`);
      stage.style.setProperty("--yof-on", at.on.toFixed(3));
      stage.style.setProperty("--yof-ry", `${clamp((at.x - 0.5) * 2 * TILT_MOST, -TILT_MOST, TILT_MOST).toFixed(2)}deg`);
      stage.style.setProperty("--yof-rx", `${clamp(-(at.y - 0.5) * 2 * TILT_MOST, -TILT_MOST, TILT_MOST).toFixed(2)}deg`);
    };
    const settle = () => {
      if (stopped) return;
      at.vx = (at.vx + (at.tx - at.x) * 0.1) * 0.78;
      at.vy = (at.vy + (at.ty - at.y) * 0.1) * 0.78;
      at.x += at.vx;
      at.y += at.vy;
      at.on += (at.ton - at.on) * 0.09;
      place();
      if (Math.abs(at.vx) + Math.abs(at.vy) + Math.abs(at.tx - at.x) + Math.abs(at.ty - at.y) + Math.abs(at.ton - at.on) > 0.0015) requestAnimationFrame(settle);
      else {
        at.on = at.ton;
        place();
        at.running = false;
      }
    };
    const go = (x: number, y: number, on: number) => {
      if (at.tx === x && at.ty === y && at.ton === on) return;
      at.tx = x;
      at.ty = y;
      at.ton = on;
      if (!at.running) {
        at.running = true;
        requestAnimationFrame(settle);
      }
    };
    const rest = () => go(REST.x, REST.y, 0);
    const aim = (x: number, y: number) => go(x, y, 1);
    // Both sides of the division are measured on the screen, so the page's enlarging on a big screen cancels out.
    const follow = (event: globalThis.PointerEvent) => {
      moves++;
      const box = stage.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      // Past a fifth of the card's size away, the pointer is busy with something else on the page.
      if (x < -0.2 || x > 1.2 || y < -0.2 || y > 1.2) rest();
      else aim(x, y);
    };
    const lifted = (event: globalThis.PointerEvent) => {
      if (event.pointerType === "touch") rest();
    };
    const left = () => rest();
    light.current = {
      aim: (x, y) => {
        moves++;
        aim(x, y);
      },
      rest: () => {
        moves++;
        rest();
      },
    };
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerdown", follow);
    window.addEventListener("pointerup", lifted);
    window.addEventListener("pointercancel", lifted);
    document.documentElement.addEventListener("pointerleave", left);

    // Straight after a reveal the light passes once along the print, left to right, and goes back to rest.
    let pass = 0;
    if (passAfter.current) {
      passAfter.current = false;
      const started = performance.now();
      const mine = moves;
      const along = (now: number) => {
        if (stopped || moves !== mine) return;
        const t = (now - started) / PASS_MS;
        if (t >= 1) return rest();
        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        go(0.1 + 0.8 * eased, 0.4, 1);
        pass = requestAnimationFrame(along);
      };
      pass = requestAnimationFrame(along);
    }
    return () => {
      stopped = true;
      cancelAnimationFrame(pass);
      light.current = null;
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerdown", follow);
      window.removeEventListener("pointerup", lifted);
      window.removeEventListener("pointercancel", lifted);
      document.documentElement.removeEventListener("pointerleave", left);
      for (const name of ["gx", "gy", "hx", "hy", "rx", "ry", "on"]) stage.style.removeProperty(`--yof-${name}`);
    };
  }, [reduced, covered]);

  // A card that was covered gets the one pass of the light when it is uncovered.
  const passAfter = useRef(false);
  useEffect(() => {
    if (covered) passAfter.current = true;
  }, [covered]);

  /** One line: the title is shortened, never the year or the rating. */
  function readoutFor(film: Card["films"][number]): string {
    const rest = aboutFilm(film);
    let title = film.title;
    while (measure && measure(title + rest) > 89 && title.length > 8) title = `${title.slice(0, -2).trimEnd()}…`;
    return title + rest;
  }

  /**
   * Names one film in the line under the strip. Nothing is drawn on a line. The keyboard has no pointer to carry
   * the light, so it brings the light to the film it reads, and gets a small tick in the margin under it.
   */
  function point(index: number, byKey = false, isOpen = open !== null && !closing) {
    const strip = stripRef.current;
    const tick = tickRef.current;
    const out = readoutRef.current;
    if (!strip || !tick || !out) return;
    reading.current = index;
    tick.style.display = "none";
    if (index < 0 || !layout) {
      out.textContent = hint(isOpen);
      out.classList.add("yof-idle");
      strip.removeAttribute("aria-valuetext");
      return;
    }
    const film = card.films[index];
    out.textContent = readoutFor(film);
    out.classList.remove("yof-idle");
    strip.setAttribute("aria-valuenow", String(index + 1));
    strip.setAttribute("aria-valuetext", film.title + aboutFilm(film));
    if (!byKey) return;
    if (isOpen) {
      placeTick();
      return;
    }
    const bright = layout.bright.find((one) => one.film === index);
    const centre = bright ? bright.centre : layout.boxes[index].x + layout.boxes[index].w / 2;
    tick.style.cssText = `display:block;left:${(centre - layout.frame.x).toFixed(2)}cqw`;
    // The card is five wide and seven tall, and the strip's zone starts 18.2 hundredths of its width down.
    light.current?.aim(centre / 100, (18.2 + layout.frame.y + layout.frame.h / 2) / 140);
  }

  /** In an open decade, the tick sits under the line being read and follows it as the strip scrolls. */
  function placeTick() {
    const zoom = openRef.current;
    const tick = tickRef.current;
    if (!zoom || !tick) return;
    const line = zoom.querySelector<HTMLElement>(`[data-film="${reading.current}"]`);
    if (!line) {
      tick.style.display = "none";
      return;
    }
    const x = line.offsetLeft + line.offsetWidth / 2 - zoom.scrollLeft;
    tick.style.cssText = x < 0 || x > zoom.clientWidth ? "display:none" : `display:block;left:${((x / zoom.clientWidth) * 100).toFixed(2)}%`;
  }

  /** The film under a point on the screen, while all years show. */
  function filmUnder(clientX: number): number {
    const strip = stripRef.current;
    if (!layout || !strip) return -1;
    const box = strip.getBoundingClientRect();
    return filmAt(layout, layout.frame.x + clamp((clientX - box.left) / box.width, 0, 1) * layout.frame.w);
  }

  function openUnit(unit: number) {
    if (!layout || closing) return;
    setOpen({ unit, decade: openDecade(card, layout, unit, openMetrics(cardWidth)), animate: !reduced });
    setSaid(`${layout.units[unit].name}, ${formatCount(layout.units[unit].count)} films.`);
    point(-1, false, true);
  }

  function backToAllYears() {
    if (!open || closing) return;
    setSaid("All years.");
    point(-1, false, false);
    if (reduced) setOpen(null);
    else setClosing(true);
  }

  /** Where a line stood in the strip of all years, as a move from its place in the open decade. */
  function fromPlace(line: OpenLine, decade: OpenDecade, scrolled = 0): string {
    if (!layout) return "";
    const box = layout.boxes[line.film];
    const x = box.x - decade.box.x - line.left + scrolled;
    return `translateX(${x.toFixed(2)}cqw) scale(${Math.max(box.w / decade.slot, 0.004).toFixed(4)}, ${(layout.frame.h / decade.box.h).toFixed(4)})`;
  }

  // Opening: the lines spread out from where they stood.
  useLayoutEffect(() => {
    const zoom = openRef.current;
    if (!zoom) return;
    zoom.classList.remove("yof-from", "yof-move", "yof-leaving");
    if (!open) return;
    zoom.scrollLeft = 0;
    countInView();
    if (!open.animate) return;
    const lines = [...zoom.children] as HTMLElement[];
    zoom.classList.add("yof-from");
    lines.forEach((line, n) => (line.style.transform = fromPlace(open.decade.lines[n], open.decade)));
    zoom.getBoundingClientRect();
    const frame = requestAnimationFrame(() => {
      zoom.classList.add("yof-move");
      zoom.classList.remove("yof-from");
      for (const line of lines) line.style.transform = "";
    });
    return () => cancelAnimationFrame(frame);
    // Only a new decade opens. The functions it calls read what is on screen at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Going back: the opening, run the other way.
  useLayoutEffect(() => {
    const zoom = openRef.current;
    if (!closing || !zoom || !open) return;
    const scrolled = (zoom.scrollLeft / zoom.clientWidth) * open.decade.box.w;
    zoom.classList.add("yof-move", "yof-leaving");
    ([...zoom.children] as HTMLElement[]).forEach((line, n) => (line.style.transform = fromPlace(open.decade.lines[n], open.decade, scrolled)));
    const timer = setTimeout(() => {
      setOpen(null);
      setClosing(false);
      setInView(null);
    }, CLOSE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing]);

  /** Works out which lines are in view, "1 to 9 of 292", and which year or decade they start in. */
  function countInView() {
    const zoom = openRef.current;
    if (!zoom || !open || zoom.clientWidth === 0) return;
    const { lines, box } = open.decade;
    const low = (zoom.scrollLeft / zoom.clientWidth) * box.w;
    const half = open.decade.slot / 2;
    const seen = lines.filter((line) => line.left + half >= low && line.left + half <= low + box.w);
    if (seen.length === 0) return;
    const next = { from: seen[0].n + 1, to: seen[seen.length - 1].n + 1, jump: seen[0].jump };
    setInView((now) => (now && now.from === next.from && now.to === next.to && now.jump === next.jump ? now : next));
  }

  function jumpTo(jump: number) {
    const zoom = openRef.current;
    const line = open?.decade.lines.find((one) => one.jump === jump);
    if (!zoom || !open || !line) return;
    zoom.scrollTo({ left: Math.max((line.left / open.decade.box.w) * zoom.clientWidth - 2, 0), behavior: reduced ? "auto" : "smooth" });
    point(line.film);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!layout || closing) return;
    const list = open ? open.decade.lines.map((line) => line.film) : card.films.map((_, index) => index);
    const at = list.indexOf(reading.current);
    let go: number;
    if (event.key === "ArrowRight") go = list[Math.min(at + 1, list.length - 1)];
    else if (event.key === "ArrowLeft") go = list[Math.max(at - 1, 0)];
    else if (event.key === "Home") go = list[0];
    else if (event.key === "End") go = list[list.length - 1];
    else if ((event.key === "Enter" || event.key === " ") && !open) {
      event.preventDefault();
      const keep = Math.max(reading.current, 0);
      openUnit(layout.boxes[keep].unit);
      // The tick finds its line once the decade has been drawn.
      reading.current = keep;
      requestAnimationFrame(() => {
        point(keep, true, true);
        bringIntoView(keep);
      });
      return;
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      const keep = reading.current;
      backToAllYears();
      if (keep >= 0) point(keep, true, false);
      return;
    } else return;
    event.preventDefault();
    point(go, true);
    bringIntoView(go);
  }

  /** In an open decade, scrolls just far enough for a film's line to be seen. */
  function bringIntoView(index: number) {
    const zoom = openRef.current;
    const line = zoom?.querySelector<HTMLElement>(`[data-film="${index}"]`);
    if (!zoom || !line) return;
    zoom.scrollLeft = Math.min(Math.max(zoom.scrollLeft, line.offsetLeft + line.offsetWidth - zoom.clientWidth + 4), line.offsetLeft - 4);
    placeTick();
  }

  function turn() {
    setTurned(!turned);
    setSaid(turned ? "The print." : "The inspection report.");
  }

  /** Draws the picture and hands it to the browser to save. It is printed without private logs. */
  async function savePicture() {
    const shown = stillIsCard ? card : still;
    try {
      if (!shown || !tools) throw new Error("There is no picture to draw.");
      const { faces, palette, leadLines } = tools;
      // The picture is always the same size, so its captions are seated for its own type and not a phone's.
      const measure: Measure = (text) => tools.widthIn(`500 31px ${faces.sans}`, text);
      const canvas = document.createElement("canvas");
      canvas.width = CARD_PICTURE_WIDTH;
      canvas.height = CARD_PICTURE_HEIGHT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser can’t draw the picture.");
      drawPicture(ctx, shown, layoutFront(shown, measure), shown.front[0] ? leadLines(shown.front[0]) : [], palette, faces);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("This browser couldn’t make the picture.");
      // A link pressed by the page is how a browser is asked to save a file it was not sent.
      const address = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = address;
      link.download = CARD_PICTURE_FILE_NAME;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(address), 1000);
      setPicture("saved");
    } catch {
      setPicture("failed");
    }
  }

  if (cannotDraw) throw new Error(cannotDraw);

  const isOpen = open !== null && !closing;
  const box = open ? open.decade.box : layout?.frame;
  const cqw = (value: number) => `${value.toFixed(2)}cqw`;
  const most = Math.max(1, ...card.report.flatMap((row) => row.chart ?? []));

  return (
    <section
      aria-labelledby="yof-name"
      className={className}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !turned) return;
        // Inside a window, Escape turns the card back first, and only then closes the window.
        event.preventDefault();
        turn();
      }}
    >
      <div ref={stageRef} className={`yof-stage${reduced ? " yof-still" : ""}`} style={{ "--yof-small": `${small.toFixed(3)}cqw`, "--yof-reach": `${CARD_LIGHT_REACH}cqw` } as CSSProperties}>
        <div className="yof-tilt">
          <div className={`yof-flip${turned ? " yof-turned" : ""}`}>
            <div ref={frontRef} className="yof-face yof-front" inert={turned}>
              <div className="yof-band">
                <div>
                  <h2 id="yof-name">{card.name}</h2>
                  <p className="yof-made">{card.made}</p>
                </div>
                <span className="yof-swatches" aria-hidden="true">
                  {card.swatches.map((colour) => (
                    <i key={colour} style={{ background: colour }} />
                  ))}
                </span>
              </div>

              <div className={`yof-zone${open ? " yof-zoomed" : ""}${closing ? " yof-closing" : ""}`}>
                <canvas
                  ref={printRef}
                  className="yof-print"
                  width={PRINT_WIDTH}
                  height={PRINT_HEIGHT}
                  role="img"
                  aria-label={`${formatCount(card.films.length)} films as bands of light in order of release. The brightest are the highest rated.`}
                />
                <canvas ref={haloRef} className="yof-halo" width={HALO_WIDTH} height={HALO_HEIGHT} aria-hidden="true" />
                <div className="yof-marks">
                  {layout && !isOpen && (
                    <>
                      {layout.rules.map((line, index) => (
                        <i key={index} style={{ left: cqw(line.x), top: cqw(line.top), height: cqw(line.h) }} />
                      ))}
                      {layout.labels.map((label, index) => {
                        const style = { [label.anchor]: cqw(label.anchor === "left" ? label.x : 100 - label.x), top: cqw(label.top) };
                        const unit = label.unit;
                        // The lowest row of marks has nothing under it to press, so its marks are taller places to press.
                        const lowest = label.top >= Math.max(...layout.labels.map((one) => one.top));
                        return unit === undefined ? (
                          <span key={index} style={style}>
                            {label.text}
                          </span>
                        ) : (
                          <button
                            key={index}
                            type="button"
                            style={style}
                            className={lowest ? "yof-low" : undefined}
                            aria-label={`Open the ${label.text}`}
                            onClick={() => {
                              openUnit(unit);
                              stripRef.current?.focus({ preventScroll: true });
                            }}
                          >
                            {label.text}
                          </button>
                        );
                      })}
                    </>
                  )}
                  {layout && open && isOpen && (
                    <>
                      <span style={{ left: cqw(open.decade.box.x), top: "2.4cqw" }}>
                        {layout.units[open.unit].name}: {formatCount(layout.units[open.unit].count)} films
                      </span>
                      <button
                        type="button"
                        className="yof-all-years"
                        style={{ right: cqw(100 - open.decade.box.x - open.decade.box.w), top: "2.4cqw" }}
                        onClick={() => {
                          backToAllYears();
                          stripRef.current?.focus({ preventScroll: true });
                        }}
                      >
                        All years
                      </button>
                      {open.decade.jumps.length > 1 &&
                        open.decade.jumps.map((jump, index) => (
                          <button
                            key={jump.mark}
                            type="button"
                            className="yof-year"
                            aria-current={inView?.jump === index ? "true" : undefined}
                            aria-label={`Go to ${jump.mark}`}
                            style={{
                              left: cqw(open.decade.box.x + index * Math.min(jump.mark.endsWith("s") ? 11 : 9, open.decade.box.w / open.decade.jumps.length)),
                              top: "7.4cqw",
                            }}
                            onClick={() => jumpTo(index)}
                          >
                            {jump.mark}
                          </button>
                        ))}
                      {open.decade.width > open.decade.box.w + 0.5 && inView && (
                        <span className="yof-count" style={{ left: cqw(open.decade.box.x), top: cqw(open.decade.box.y + open.decade.box.h + 1.6) }}>
                          {formatCount(inView.from)} to {formatCount(inView.to)} of {formatCount(open.decade.lines.length)}
                        </span>
                      )}
                    </>
                  )}
                </div>

                <div
                  ref={stripRef}
                  className="yof-strip"
                  style={box && { left: cqw(box.x), top: cqw(box.y), width: cqw(box.w), height: cqw(box.h) }}
                  tabIndex={0}
                  role="slider"
                  aria-label="Films in order of release. Arrow keys read one film at a time. Enter opens the decade."
                  aria-valuemin={1}
                  aria-valuemax={card.films.length}
                  aria-valuenow={1}
                  onPointerDown={(event) => {
                    pressedAt.current = event.clientX;
                    // A finger has no hover: the film under it is named as soon as it is down.
                    if (event.pointerType === "touch" && !open && !closing) point(filmUnder(event.clientX));
                  }}
                  onPointerMove={(event) => {
                    if (!open && !closing) point(filmUnder(event.clientX));
                  }}
                  onPointerOver={(event: PointerEvent<HTMLDivElement>) => {
                    const line = (event.target as HTMLElement).closest<HTMLElement>(".yof-line");
                    if (line && isOpen) point(Number(line.dataset.film));
                  }}
                  onPointerLeave={() => {
                    if (document.activeElement !== stripRef.current) point(-1);
                  }}
                  onClick={(event) => {
                    // A drag along the strip reads. Only a press that stays put opens a decade.
                    if (!layout || closing || open || (pressedAt.current !== null && Math.abs(event.clientX - pressedAt.current) > 8)) return;
                    openUnit(layout.boxes[filmUnder(event.clientX)].unit);
                  }}
                  onKeyDown={onKeyDown}
                  onBlur={() => {
                    // The keyboard carried the light here, so it goes back to rest when the keyboard leaves.
                    if (tickRef.current?.style.display === "block") light.current?.rest();
                    point(-1);
                  }}
                >
                  <div ref={tickRef} className="yof-tick" />
                  <div
                    ref={openRef}
                    className="yof-open"
                    style={open ? ({ "--yof-slot": cqw(open.decade.slot), "--yof-gap": cqw(open.decade.gap), "--yof-between": cqw(open.decade.between) } as CSSProperties) : undefined}
                    onScroll={() => {
                      countInView();
                      if (tickRef.current?.style.display === "block") placeTick();
                    }}
                  >
                    {open && <OpenLines card={card} decade={open.decade} />}
                  </div>
                </div>

                {/* Its words are written by point(), on every move of the pointer, so React leaves them alone. */}
                <p ref={readoutRef} className="yof-readout yof-idle" style={layout ? { top: cqw(layout.readoutTop) } : undefined} aria-hidden="true" />
              </div>

              <div className="yof-label">
                <p className="yof-lead">
                  {lead.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </p>
                <ul className="yof-rows">
                  {card.front.slice(1).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                <dl className="yof-fields">
                  {card.fields.map((field) => (
                    <div key={field.name}>
                      <dt>{field.name}</dt>
                      <dd>{field.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="yof-glare" />
              <div className="yof-shade" />
            </div>

            <div className="yof-face yof-back" inert={!turned}>
              <div className="yof-sheet" tabIndex={0} role="group" aria-labelledby="yof-report">
                <h2 id="yof-report">Inspection report</h2>
                <p className="yof-about">{card.about}</p>
                <ul className="yof-report">
                  {card.report.map((row) => (
                    <li key={row.fact}>
                      <span>
                        <b>{row.fact}</b>
                        {row.proof && <em>{row.proof}</em>}
                      </span>
                      {row.chart && (
                        <span className="yof-chart" aria-hidden="true">
                          {row.chart.map((count, step) => (
                            <i key={step} style={{ height: cqw((6 * count) / most) }} />
                          ))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                <h3>Reading the print</h3>
                <ul className="yof-key">{layout && keyLines(card, layout).map((line) => <li key={line}>{line}</li>)}</ul>
                <footer>
                  <span>{APP_NAME}</span>
                  <span>Film data from TMDB and Wikidata.</span>
                </footer>
              </div>
              <div className="yof-glare" />
              <div className="yof-shade" />
            </div>
          </div>
        </div>
      </div>

      <div className="yof-acts mt-5 flex flex-wrap items-center gap-3">
        <Button variant="quiet" onClick={turn}>
          {turned ? "Turn back" : "Turn over"}
        </Button>
        {(stillIsCard || still) && (
          <Button variant="quiet" onClick={savePicture}>
            Save as a picture
          </Button>
        )}
        {!reduced && onPlayAgain && (
          <Button
            variant="outlined"
            onClick={() => {
              if (turned) turn();
              if (open) setOpen(null);
              setClosing(false);
              onPlayAgain();
            }}
          >
            Play again
          </Button>
        )}
      </div>
      {!reduced && <p className="yof-acts mt-3 text-sm text-soft">{turned ? "The report on the print." : "Move the light across the print."}</p>}
      {picture === "saved" && (
        <p role="status" className="mt-3 text-sm text-soft">
          Saved as {CARD_PICTURE_FILE_NAME}.{!stillIsCard && " Private logs are left out of it."}
        </p>
      )}
      {picture === "failed" && (
        <p role="alert" className="mt-3 text-sm text-soft">
          The picture didn’t save. Try again.
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </section>
  );
}

/** The lines of an open decade. Every line is one width, lit by its rating, with its title along it and its rating as a figure at its foot. */
const OpenLines = memo(function OpenLines({ card, decade }: { card: Card; decade: OpenDecade }) {
  return decade.lines.map((line) => {
    const film = card.films[line.film];
    const style = { "--yof-c": film.colour, "--yof-a": line.light.toFixed(2), "--yof-t": `var(--print-ink-${line.ink})` } as CSSProperties;
    return (
      <div
        key={line.film}
        className={`yof-line${line.first ? " yof-first" : ""}`}
        data-film={line.film}
        style={style}
      >
        <i />
        <span>{film.title}</span>
        <em aria-hidden="true">{line.figure}</em>
      </div>
    );
  });
});

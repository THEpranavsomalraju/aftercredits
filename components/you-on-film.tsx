"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/button";
import { APP_NAME, CARD_PICTURE_FILE_NAME, CARD_PICTURE_HEIGHT, CARD_PICTURE_WIDTH, RATING_MAX } from "@/lib/config";
import type { Card } from "@/lib/card/card";
import { drawHalation, drawPicture, drawPrint, paletteFrom, PRINT_HEIGHT, PRINT_WIDTH, type Faces, type Palette } from "@/lib/card/draw";
import { LeftOutOnError } from "@/components/left-out-on-error";
import { filmAt, keyLines, layoutFront, type Layout, type Measure } from "@/lib/card/layout";
import { openDecade, type OpenDecade, type OpenLine } from "@/lib/card/open";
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
};

/**
 * "You on film": one card printed from the person's whole log, on their own profile.
 *
 * The front is a strip of film with one line of light a film, in order of release. Pointing at the strip,
 * dragging along it or walking it with the arrow keys names one film in the fixed line under it, and nothing
 * on the strip itself changes. A decade opens to fill the strip. The back has every finding with its proof.
 * The card is worked out on the server (lib/card). This only lays it out, draws it and moves the light.
 */
export function YouOnFilm({ standIn, ...props }: YouOnFilmProps) {
  const { own, ready } = useMyLogs();
  // The made-up log's card is only for a browser that keeps no log of its own.
  if (standIn && (!ready || own)) return null;
  // The card is a drawing. If it cannot be made, the rest of the profile must still show.
  return (
    <LeftOutOnError>
      <CardOnPage {...props} />
    </LeftOutOnError>
  );
}

/** The star a rating is drawn with when a decade is open, in a box 24 wide and tall. */
const STAR_SHAPE = "M12 2.2l3 6.3 6.9.9-5 4.8 1.3 6.8L12 17.7 5.8 21l1.3-6.8-5-4.8 6.9-.9z";

/** Where the light rests when no pointer is near: upper left, as a share of the card's width and height. */
const REST = { x: 0.3, y: 0.22 };
/** The most the card leans toward the light, in degrees. */
const TILT_MOST = 8;
/** The first printing: each pass sweeps for this long, the next starts this much later, and the words follow. */
const SWEEP_MS = 620;
const STAGGER_MS = 470;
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
  if (isOpen) return "Wider and brighter is rated higher. Point at a line for the rest.";
  return matchMedia("(hover: none)").matches ? "Drag to read a line. Tap a decade to open it." : "Point at a line to read it. Pick a decade to open it.";
}

/** What is needed to lay out and draw, once the browser has the card's fonts. */
type Tools = { measure: Measure; faces: Faces; palette: Palette; leadLines: (text: string) => string[] };

function CardOnPage({ card, still, stillIsCard, className = "mt-14" }: Omit<YouOnFilmProps, "standIn">) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLCanvasElement>(null);
  const haloRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLDivElement>(null);
  const tickRef = useRef<HTMLDivElement>(null);
  const readoutRef = useRef<HTMLParagraphElement>(null);
  const tools = useRef<Tools | null>(null);
  /** The film being read, by its place in card.films. -1 for none. */
  const reading = useRef(-1);
  const pressedAt = useRef<number | null>(null);

  const reduced = useReducedMotion();
  const [layout, setLayout] = useState<Layout | null>(null);
  const [lead, setLead] = useState<string[]>(card.front.slice(0, 1));
  /** The decade that is open, if any. While it closes it is still here, so its lines can travel back. */
  const [open, setOpen] = useState<{ unit: number; decade: OpenDecade; animate: boolean } | null>(null);
  const [closing, setClosing] = useState(false);
  /** Which lines of the open decade are in view: "1 to 12 of 106", and the year mark they start under. */
  const [inView, setInView] = useState<{ from: number; to: number; jump: number } | null>(null);
  const [turned, setTurned] = useState(false);
  const [said, setSaid] = useState("");
  const [picture, setPicture] = useState<"saved" | "failed" | null>(null);

  // Text is measured and drawn with whatever font is there at that moment, so wait for the faces, but not for ever.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let stopped = false;
    const style = getComputedStyle(stage);
    const token = (name: string) => style.getPropertyValue(`--print-${name}`).trim();
    const faces: Faces = { sans: style.fontFamily, serif: getComputedStyle(stage.querySelector(".yof-lead") ?? stage).fontFamily };
    const wanted = [`400 30px ${faces.sans}`, `500 30px ${faces.sans}`, `600 30px ${faces.sans}`, `700 30px ${faces.sans}`, `400 30px ${faces.serif}`];
    void Promise.race([
      Promise.all(wanted.map((face) => document.fonts.load(face))).catch(() => {}),
      new Promise((done) => setTimeout(done, 2500)),
    ]).then(() => {
      if (stopped) return;
      const ruler = document.createElement("canvas").getContext("2d");
      // Without its colours the card is not drawn at all: it stays the empty box it was while loading.
      const palette = paletteFrom(token);
      if (!ruler || !palette) return;
      const widthIn = (font: string, text: string) => {
        ruler.font = font;
        return ruler.measureText(text).width / 10;
      };
      const measure: Measure = (text) => widthIn(`500 31px ${faces.sans}`, text);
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
      tools.current = {
        measure,
        faces,
        leadLines,
        palette,
      };
      setLayout(layoutFront(card, measure));
      if (card.front[0]) setLead(leadLines(card.front[0]));
    });
    return () => {
      stopped = true;
    };
  }, [card]);

  // Drawing. The first time the card comes into view the strip is printed in passes: silver, then each colour,
  // left to right. With reduced motion, and every time after, it is simply the finished print.
  useEffect(() => {
    const print = printRef.current?.getContext("2d");
    const halo = haloRef.current?.getContext("2d");
    const front = frontRef.current;
    const stage = stageRef.current;
    if (!layout || !tools.current || !print || !halo || !front || !stage) return;
    const { palette } = tools.current;
    /** Raised to cancel a printing that is still running. */
    let printing = 0;
    drawHalation(halo, card, layout, palette);
    if (readoutRef.current && reading.current < 0) readoutRef.current.textContent = hint(false);

    const finish = () => {
      printing++;
      front.classList.remove("yof-setting");
      stage.style.setProperty("--yof-halo", "1");
      drawPrint(print, card, layout, palette);
    };
    if (reduced) {
      finish();
      return;
    }

    drawPrint(print, card, layout, palette, [0, 0, 0, 0]);
    stage.style.setProperty("--yof-halo", "0");
    const watcher = new IntersectionObserver(
      (entries) => {
        // Several changes can arrive together, and the newest is the one that counts.
        if (!entries[entries.length - 1]?.isIntersecting) return;
        watcher.disconnect();
        strike();
      },
      { threshold: 0.35 },
    );
    watcher.observe(stage);
    stage.addEventListener("yof-again", strike);

    function strike() {
      if (!layout) return;
      const run = ++printing;
      front?.classList.add("yof-setting");
      stage?.style.setProperty("--yof-halo", "0");
      const began = performance.now();
      const after = 4 * STAGGER_MS + 160;
      const ease = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
      const frame = (now: number) => {
        if (run !== printing || !print) return;
        const t = now - began;
        drawPrint(print, card, layout, palette, [0, 1, 2, 3].map((pass) => ease((t - pass * STAGGER_MS) / SWEEP_MS)));
        if (t > after) {
          front?.classList.remove("yof-setting");
          stage?.style.setProperty("--yof-halo", "1");
        }
        if (t < after + 460) requestAnimationFrame(frame);
        else drawPrint(print, card, layout, palette);
      };
      requestAnimationFrame(frame);
    }

    return () => {
      printing++;
      watcher.disconnect();
      stage.removeEventListener("yof-again", strike);
    };
  }, [card, layout, reduced]);

  // The light: it follows the pointer while the pointer is near the card, and the card leans toward it on a soft spring.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || reduced) return;
    const light = { x: REST.x, y: REST.y, vx: 0, vy: 0, tx: REST.x, ty: REST.y, running: false };
    let stopped = false;
    const place = () => {
      stage.style.setProperty("--yof-gx", `${light.x * 100}%`);
      stage.style.setProperty("--yof-gy", `${light.y * 100}%`);
      // The strip's zone is the middle 54% of the card, under a 13% band.
      stage.style.setProperty("--yof-hx", `${light.x * 100}%`);
      stage.style.setProperty("--yof-hy", `${((light.y - 0.13) / 0.54) * 100}%`);
      stage.style.setProperty("--yof-ry", `${clamp((light.x - 0.5) * 2 * TILT_MOST, -TILT_MOST, TILT_MOST).toFixed(2)}deg`);
      stage.style.setProperty("--yof-rx", `${clamp(-(light.y - 0.5) * 2 * TILT_MOST, -TILT_MOST, TILT_MOST).toFixed(2)}deg`);
    };
    const settle = () => {
      if (stopped) return;
      light.vx = (light.vx + (light.tx - light.x) * 0.1) * 0.78;
      light.vy = (light.vy + (light.ty - light.y) * 0.1) * 0.78;
      light.x += light.vx;
      light.y += light.vy;
      place();
      if (Math.abs(light.vx) + Math.abs(light.vy) + Math.abs(light.tx - light.x) + Math.abs(light.ty - light.y) > 0.0008) requestAnimationFrame(settle);
      else light.running = false;
    };
    const aim = (x: number, y: number) => {
      if (light.tx === x && light.ty === y) return;
      light.tx = x;
      light.ty = y;
      if (!light.running) {
        light.running = true;
        requestAnimationFrame(settle);
      }
    };
    const follow = (event: globalThis.PointerEvent) => {
      const box = stage.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      // Past a fifth of the card's size away, the pointer is busy with something else on the page.
      if (x < -0.2 || x > 1.2 || y < -0.2 || y > 1.2) aim(REST.x, REST.y);
      else aim(x, y);
    };
    const rest = () => aim(REST.x, REST.y);
    const lifted = (event: globalThis.PointerEvent) => {
      if (event.pointerType === "touch") rest();
    };
    window.addEventListener("pointermove", follow);
    window.addEventListener("pointerup", lifted);
    document.documentElement.addEventListener("pointerleave", rest);
    return () => {
      stopped = true;
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", lifted);
      document.documentElement.removeEventListener("pointerleave", rest);
      for (const name of ["gx", "gy", "hx", "hy", "rx", "ry"]) stage.style.removeProperty(`--yof-${name}`);
    };
  }, [reduced]);

  /** One line: the title is shortened, never the year or the rating. */
  function readoutFor(film: Card["films"][number]): string {
    const rest = aboutFilm(film);
    const measure = tools.current?.measure;
    let title = film.title;
    while (measure && measure(title + rest) > 89 && title.length > 8) title = `${title.slice(0, -2).trimEnd()}…`;
    return title + rest;
  }

  /**
   * Names one film in the line under the strip. Nothing is drawn on the strip, so the light and the glow are
   * left alone. Only the keyboard gets a mark: a small tick in the margin under the film.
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
    setOpen({ unit, decade: openDecade(card, layout, unit), animate: !reduced });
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
    return `translateX(${x.toFixed(2)}cqw) scale(${Math.max(box.w / line.w, 0.004).toFixed(4)}, ${(layout.frame.h / decade.box.h).toFixed(4)})`;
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
    const seen = lines.filter((line) => line.left + line.w / 2 >= low && line.left + line.w / 2 <= low + box.w);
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
      if (!shown || !tools.current) throw new Error("There is no picture to draw.");
      const { measure, faces, palette, leadLines } = tools.current;
      const canvas = document.createElement("canvas");
      canvas.width = CARD_PICTURE_WIDTH;
      canvas.height = CARD_PICTURE_HEIGHT;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser can’t draw the picture.");
      drawPicture(ctx, shown, shown === card && layout ? layout : layoutFront(shown, measure), shown.front[0] ? leadLines(shown.front[0]) : [], palette, faces);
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
      <div ref={stageRef} className="yof-stage">
        <div className="yof-tilt">
          <div className={`yof-flip${turned ? " yof-turned" : ""}`}>
            <div ref={frontRef} className="yof-face yof-front yof-setting" inert={turned}>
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
                <canvas ref={haloRef} className="yof-halo" width={PRINT_WIDTH} height={PRINT_HEIGHT} aria-hidden="true" />
                <svg width="0" height="0" className="absolute" aria-hidden="true">
                  <defs>
                    <path id="yof-star-shape" d={STAR_SHAPE} />
                    <symbol id="yof-star" viewBox="0 0 24 24">
                      <use href="#yof-star-shape" fill="currentColor" />
                    </symbol>
                    <symbol id="yof-half-star" viewBox="0 0 24 24">
                      <use href="#yof-star-shape" fill="currentColor" opacity="0.28" />
                      <clipPath id="yof-left-half">
                        <rect x="0" y="0" width="12" height="24" />
                      </clipPath>
                      <use href="#yof-star-shape" fill="currentColor" clipPath="url(#yof-left-half)" />
                    </symbol>
                  </defs>
                </svg>

                <div className="yof-marks">
                  {layout && !isOpen && (
                    <>
                      {layout.rules.map((line, index) => (
                        <i key={index} style={{ left: cqw(line.x), top: cqw(line.top), height: cqw(line.h) }} />
                      ))}
                      {layout.labels.map((label, index) => {
                        const style = { [label.anchor]: cqw(label.anchor === "left" ? label.x : 100 - label.x), top: cqw(label.top) };
                        const unit = label.unit;
                        return unit === undefined ? (
                          <span key={index} style={style}>
                            {label.text}
                          </span>
                        ) : (
                          <button
                            key={index}
                            type="button"
                            style={style}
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
                  onPointerDown={(event) => (pressedAt.current = event.clientX)}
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
                  onBlur={() => point(-1)}
                >
                  <div ref={tickRef} className="yof-tick" />
                  <div
                    ref={openRef}
                    className="yof-open"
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

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button variant="quiet" onClick={turn}>
          {turned ? "Turn back" : "Turn over"}
        </Button>
        {(stillIsCard || still) && (
          <Button variant="quiet" onClick={savePicture}>
            Save as a picture
          </Button>
        )}
        {!reduced && (
          <Button
            variant="outlined"
            onClick={() => {
              if (turned) turn();
              stageRef.current?.dispatchEvent(new Event("yof-again"));
            }}
          >
            Play again
          </Button>
        )}
      </div>
      {!reduced && <p className="mt-3 text-sm text-soft">{turned ? "The report on the print." : "Move the light across the print."}</p>}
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

/** The lines of an open decade. Each is as wide and as bright as its rating, with its title along it and its stars at its foot. */
const OpenLines = memo(function OpenLines({ card, decade }: { card: Card; decade: OpenDecade }) {
  return decade.lines.map((line) => {
    const film = card.films[line.film];
    const style = {
      width: `${line.w.toFixed(2)}cqw`,
      "--yof-lh": `${(line.two ? line.w / 2 : line.w).toFixed(2)}cqw`,
      "--yof-s": `${line.foot.toFixed(2)}cqw`,
      "--yof-c": film.colour,
      "--yof-a": line.light.toFixed(2),
      "--yof-t": `var(--print-ink-${line.ink})`,
    } as CSSProperties;
    return (
      <div
        key={line.film}
        className={`yof-line${line.first ? " yof-first" : ""}${line.two ? " yof-two" : ""}${film.rating === RATING_MAX ? " yof-five" : ""}`}
        data-film={line.film}
        style={style}
      >
        <i />
        <span>{film.title}</span>
        {film.rating !== null && (
          <em aria-hidden="true">
            {Array.from({ length: Math.floor(film.rating) }, (_, star) => (
              <svg key={star}>
                <use href="#yof-star" />
              </svg>
            ))}
            {film.rating % 1 !== 0 && (
              <svg>
                <use href="#yof-half-star" />
              </svg>
            )}
          </em>
        )}
      </div>
    );
  });
});

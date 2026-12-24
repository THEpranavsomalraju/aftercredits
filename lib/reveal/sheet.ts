import { glowColour } from "@/lib/card/glow";
import { lightOf } from "@/lib/card/layout";
import { figure } from "@/lib/card/words";
import { RATING_MAX, REVEAL_SHEET_SECONDS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { clamp, cutToFit, drawPoster, drawPrintAt, bump, faded, fontOf, inOut, lerp, lineRect, outCubic, over, posterWidth, seg, words, type Outline, type Rect, type Scene } from "./scene";
import { sheetCell, sheetGrid, tierNames, tierOf, type SheetGrid, type SheetScreen } from "./sheet-grid";

// The contact sheet (#287), for phones and for wherever the slit-scan cannot run. Every film the person has logged
// is on the sheet at once, a frame each, decade by decade. The sheet develops from the top rating down, the fives
// first. Then every frame closes to its line, and the lines gather into the print the card carries.

/** When things happen, in seconds from the start. */
const AT = {
  /** Each rating's turn to develop, the fives first. */
  tiers: [1.0, 2.0, 2.75, 3.4, 3.95, 4.4],
  /** Every frame closes to a line. */
  close: 5.3,
  /** The lines leave for the strip, the oldest first, and the last has landed by `landed`. */
  leave: 6.5,
  landed: 8.4,
};

/** The part of a film that came first: best rated, then most seen, then oldest. */
function byBest(scene: Pick<Scene, "card">): number[] {
  const { films } = scene.card;
  return films.map((_, index) => index).sort((a, b) => (films[b].rating ?? 0) - (films[a].rating ?? 0) || films[b].views - films[a].views || a - b);
}

function screenOf(scene: Pick<Scene, "W" | "H" | "phone" | "scale">): SheetScreen {
  return { width: scene.W, height: scene.H, phone: scene.phone, scale: scene.scale };
}

/** How many films step forward as the fives come up, and how wide they get. */
function heroSize(scene: Pick<Scene, "W" | "phone" | "scale">): { count: number; width: number } {
  return scene.phone ? { count: 3, width: 78 } : { count: 5, width: clamp(scene.W * 0.075, 90 * scene.scale, 130 * scene.scale) };
}

/** The fives that step forward, when the frames are too small to read: a few, and not on top of one another. */
function heroesOf(scene: Outline, grid: SheetGrid, cells: { x: number; y: number }[]): { film: number; cell: { x: number; y: number }; width: number }[] {
  if (grid.cell.w >= 60) return [];
  const { count, width } = heroSize(scene);
  const heroes: { film: number; cell: { x: number; y: number }; width: number }[] = [];
  for (const film of byBest(scene)) {
    if (heroes.length >= count || scene.card.films[film].rating !== RATING_MAX) break;
    const cell = cells[film];
    if (heroes.some((hero) => Math.abs(hero.cell.x - cell.x) < width * 1.25 && Math.abs(hero.cell.y - cell.y) < width * 1.9)) continue;
    heroes.push({ film, cell, width });
  }
  return heroes;
}

function cellsOf(scene: Pick<Scene, "decades">, grid: SheetGrid) {
  const cell: { x: number; y: number; lag: number }[] = [];
  const label: { name: string; x: number; y: number; lag: number }[] = [];
  let place = 0;
  for (const decade of scene.decades) {
    if (grid.decadeFrames) label.push({ name: decade.name, ...sheetCell(grid, place++) });
    for (const film of decade.films) cell[film] = sheetCell(grid, place++);
  }
  return { cell, label };
}

/**
 * The posters the sheet will draw on this screen, the most wanted first: only where a frame is wide enough for
 * one, and a wider picture for the few films that step forward. Frames narrower than that are colour tiles.
 */
export function sheetPosters(scene: Outline): { film: number; width: number }[] {
  const grid = sheetGrid(scene.card.films.length, scene.decades.length, screenOf(scene));
  const heroes = heroesOf(scene, grid, cellsOf(scene, grid).cell).map((hero) => ({ film: hero.film, width: posterWidth(hero.width * scene.dpr) }));
  if (!grid.posters) return heroes;
  const width = posterWidth(grid.cell.w * scene.dpr);
  return [...heroes, ...byBest(scene).map((film) => ({ film, width }))];
}

export type Reveal = {
  /** How long it runs, in seconds. Its last part is the paper unfolding around the print. */
  seconds: number;
  /** Draws one moment, t seconds in. The canvas is already cleared, and one unit is one pixel of the screen. */
  render: (ctx: CanvasRenderingContext2D, t: number, scene: Scene) => void;
  /** Lets go of whatever it holds. */
  dispose: () => void;
};

export function makeSheet(scene: Scene): Reveal {
  const { card, palette } = scene;
  const { films } = card;
  const n = films.length;
  const grid = sheetGrid(n, scene.decades.length, screenOf(scene));
  const { cell, label } = cellsOf(scene, grid);
  const { w: cw, h: ch } = grid.cell;
  const names = tierNames(films.some((film) => film.rating === null));
  const tier = films.map((film) => tierOf(film.rating));
  const counts = names.map((_, turn) => tier.filter((one) => one === turn).length);
  const order = byBest(scene);
  const heroes = heroesOf(scene, grid, cell);
  const large = scene.layout.large;

  // When each frame develops: by rating, a turn at a time. A few large prints develop one at a time, best first.
  let tierAt = AT.tiers;
  const devAt: number[] = [];
  if (grid.few) {
    order.forEach((film, place) => (devAt[film] = 1.0 + place * Math.min(0.42, 3.5 / n)));
    tierAt = names.map((_, turn) => {
      const first = order.find((film) => tier[film] === turn);
      return first === undefined ? Infinity : devAt[first];
    });
  } else films.forEach((_, film) => (devAt[film] = AT.tiers[tier[film]] + cell[film].lag * 0.35));
  const devFor = grid.few ? 1.0 : 0.75;
  /** How brightly a frame develops: the higher rated, the brighter. */
  const lit = films.map((film) => 0.3 + 0.7 * Math.pow((film.rating ?? 1.5) / RATING_MAX, 1.3));
  const tile = films.map((film, index) => over(film.colour, 0.62 * lit[index], palette.black));
  const full = films.map((film) => over(film.colour, lightOf(film.rating), palette.black));
  const glow = films.map((film) => glowColour(film.colour));
  const titleSize = clamp(cw * 0.1, 12.5, 16) * (scene.phone ? 1 : scene.scale);

  // A sheet of very many frames is drawn once, a layer a rating, and the layers are brought up.
  type Layer = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
  let baked: { pad: number; outline: Layer; tiers: Layer[]; glow: Layer; done: Layer; merged: string } | null = null;
  if (grid.many) {
    const box = grid.box;
    const pad = Math.ceil(ch * 1.2);
    // Sharp on a dense screen, but never so many pixels that nine layers of them weigh on a phone.
    const k = Math.min(scene.dpr, Math.sqrt(2_500_000 / ((box.w + 2 * pad) * (box.h + 2 * pad))));
    const layer = (): Layer => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil((box.w + pad * 2) * k);
      canvas.height = Math.ceil((box.h + pad * 2) * k);
      const ctx = canvas.getContext("2d")!;
      ctx.setTransform(k, 0, 0, k, (pad - box.x) * k, (pad - box.y) * k);
      return { canvas, ctx };
    };
    const outline = layer();
    const tiers = names.map(layer);
    const light = layer();
    outline.ctx.strokeStyle = faded(palette.light, 0.28);
    outline.ctx.fillStyle = faded(palette.light, 0.07);
    outline.ctx.lineWidth = 1;
    films.forEach((film, index) => {
      const at = cell[index];
      if (grid.posters) outline.ctx.strokeRect(at.x + 0.5, at.y + 0.5, cw - 1, ch - 1);
      else outline.ctx.fillRect(at.x, at.y, cw, ch);
      const ctx = tiers[tier[index]].ctx;
      if (grid.posters) drawPoster(ctx, scene, index, at.x, at.y, cw, ch, { lit: lit[index] });
      else {
        ctx.fillStyle = tile[index];
        ctx.fillRect(at.x, at.y, cw, ch);
      }
      if (film.rating === RATING_MAX) {
        light.ctx.shadowColor = glow[index];
        light.ctx.shadowBlur = ch * 0.9 * k;
        light.ctx.fillStyle = glow[index];
        light.ctx.fillRect(at.x, at.y, cw, ch);
      }
    });
    const done = layer();
    done.ctx.setTransform(1, 0, 0, 1, 0, 0);
    baked = { pad, outline, tiers, glow: light, done, merged: "" };
  }
  const lay = (ctx: CanvasRenderingContext2D, layer: Layer, alpha: number, composite?: GlobalCompositeOperation) => {
    if (!baked || alpha <= 0.003) return;
    const { box } = grid;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (composite) ctx.globalCompositeOperation = composite;
    ctx.drawImage(layer.canvas, box.x - baked.pad, box.y - baked.pad, box.w + 2 * baked.pad, box.h + 2 * baked.pad);
    ctx.restore();
  };

  function render(ctx: CanvasRenderingContext2D, t: number) {
    const F = scene.F;
    // The lines have landed: from here it is the card's own strip, brought up over them.
    const arrived = seg(t, AT.landed, AT.landed + 0.4);
    if (arrived >= 1) return drawPrintAt(ctx, scene, F);

    ctx.globalAlpha = seg(t, 6.2, 7.0);
    ctx.fillStyle = palette.black;
    ctx.fillRect(F.x, F.y, F.w, F.h);
    ctx.globalAlpha = 1;

    // The decades, each named in the frame before its first film.
    const naming = 1 - seg(t, 5.7, 6.2);
    for (const one of label) {
      const alpha = outCubic(seg(t, 0.1 + one.lag, 0.6 + one.lag)) * naming;
      if (alpha <= 0) continue;
      if (grid.decadeNames) words(ctx, scene, one.name, one.x + 1, one.y + ch - 3, clamp(cw * 0.3, 9, 15 * scene.scale), { alpha: alpha * 0.75 });
      ctx.globalAlpha = alpha * 0.4;
      ctx.fillStyle = palette.light;
      ctx.fillRect(one.x + (grid.decadeNames ? 0 : cw / 2), one.y + ch * (grid.decadeNames ? 0.55 : 0.25), 1, ch * (grid.decadeNames ? 0.2 : 0.5));
      ctx.globalAlpha = 1;
    }

    const closing = baked ? seg(t, AT.close, AT.close + 0.45) : 0;
    if (baked && closing < 1) {
      // What has finished developing is kept as one picture, so a frame lays down two or three layers, not eight.
      const outlined = t >= 0.9;
      const finished = [outlined ? "o" : "", ...AT.tiers.map((at, turn) => (t >= at + 0.95 ? turn : ""))].join("");
      if (finished !== baked.merged) {
        const { done } = baked;
        done.ctx.clearRect(0, 0, done.canvas.width, done.canvas.height);
        if (outlined) done.ctx.drawImage(baked.outline.canvas, 0, 0);
        AT.tiers.forEach((at, turn) => {
          if (t >= at + 0.95) done.ctx.drawImage(baked!.tiers[turn].canvas, 0, 0);
        });
        baked.merged = finished;
      }
      lay(ctx, baked.done, 1 - closing);
      if (!outlined) lay(ctx, baked.outline, outCubic(seg(t, 0.1, 0.9)));
      AT.tiers.forEach((at, turn) => {
        const dev = seg(t, at, at + 0.95);
        if (dev > 0 && dev < 1) lay(ctx, baked!.tiers[turn], outCubic(dev) * (1 - closing));
        if (turn === 0) lay(ctx, baked!.glow, bump(dev) * 0.55 * (1 - closing), "lighter");
      });
    }

    const flying: { film: number; rect: Rect; alpha: number; flat: boolean; gone: number }[] = [];
    for (let film = 0; film < n; film++) {
      const at = cell[film];
      const end = lineRect(scene, film, F);
      const closeAt = AT.close + at.lag * 0.55;
      const closed = inOut(seg(t, closeAt, closeAt + 0.5));
      const leaveAt = AT.leave + (film / n) * 1.0;
      const gone = inOut(seg(t, leaveAt, leaveAt + 0.9));
      // A line too fine to see is kept wide enough to follow until it is nearly home.
      const lineW = lerp(Math.max(large ? 1.5 : 1.2, end.w), end.w, seg(gone, 0.7, 1));
      const w0 = lerp(cw, lineW, closed);
      const x0 = at.x + (cw - w0) / 2;
      const rect = { x: lerp(x0, end.x, gone), y: lerp(at.y, end.y, gone), w: lerp(w0, lineW, gone), h: lerp(ch, end.h, gone) };
      if (baked) {
        if (closing > 0) flying.push({ film, rect, alpha: closing, flat: closed < 0.5, gone });
        continue;
      }
      const appear = outCubic(seg(t, 0.1 + at.lag, 0.6 + at.lag));
      const dev = seg(t, devAt[film], devAt[film] + devFor);
      const five = films[film].rating === RATING_MAX;
      if (closed < 1) {
        if (dev < 1) {
          ctx.globalAlpha = appear * 0.28 * (1 - dev);
          ctx.strokeStyle = palette.light;
          ctx.lineWidth = 1;
          ctx.strokeRect(x0 + 0.5, at.y + 0.5 + (1 - appear) * 8, cw - 1, ch - 1);
          ctx.globalAlpha = 1;
        }
        if (dev > 0) {
          const up = outCubic(dev);
          if (five) {
            // A five comes up with its own light around it.
            ctx.save();
            ctx.shadowColor = glow[film];
            ctx.shadowBlur = ch * (0.25 + 0.5 * bump(dev)) * scene.dpr * (1 - closed);
            ctx.fillStyle = full[film];
            ctx.globalAlpha = up * 0.9;
            ctx.fillRect(rect.x + 2, rect.y + 2, Math.max(rect.w - 4, 0.5), rect.h - 4);
            ctx.restore();
          }
          ctx.save();
          ctx.beginPath();
          ctx.rect(rect.x, rect.y, rect.w, rect.h);
          ctx.clip();
          if (grid.posters) drawPoster(ctx, scene, film, at.x, at.y, cw, ch, { alpha: up * (1 - closed), title: cw >= 88, lit: lit[film] * (0.6 + 0.4 * up) });
          else {
            ctx.globalAlpha = up * (1 - closed);
            ctx.fillStyle = tile[film];
            ctx.fillRect(at.x, at.y, cw, ch);
          }
          ctx.restore();
          if (grid.few) {
            const alpha = up * (1 - seg(t, 5.2, 5.5));
            ctx.font = fontOf(scene, titleSize, { serif: true });
            words(ctx, scene, cutToFit(ctx, films[film].title, cw), at.x, at.y + ch + titleSize * 1.35, titleSize, { alpha, serif: true });
            const rated = films[film].rating === null ? "Not rated" : figure(films[film].rating!);
            words(ctx, scene, `${films[film].year} · ${rated}`, at.x, at.y + ch + titleSize * 2.55, 12 * (scene.phone ? 1 : scene.scale), { alpha: alpha * 0.65 });
          }
        }
      }
      if (closed > 0) flying.push({ film, rect, alpha: closed, flat: false, gone });
    }
    // The lines on their way. On a small sheet a rated line carries its light with it, and sets it down as it lands.
    const lightInFlight = !baked && n <= 120;
    for (const one of flying) {
      const { rect, film } = one;
      ctx.save();
      ctx.globalAlpha = one.alpha;
      if (lightInFlight && (films[film].rating ?? 0) >= 3 && one.gone < 1) {
        ctx.shadowColor = glow[film];
        ctx.shadowBlur = rect.h * 0.12 * lightOf(films[film].rating) * scene.dpr * (1 - one.gone);
      }
      // A large log's lines dim to the faint ground they are on the strip as they come home.
      ctx.fillStyle = one.flat ? tile[film] : large && one.gone > 0.5 ? scene.lineColour[film] : full[film];
      ctx.fillRect(rect.x, rect.y, Math.max(rect.w, 0.5), rect.h);
      ctx.restore();
    }

    // A few fives step forward, large enough to read, and go back to their place.
    heroes.forEach((hero, place) => {
      const from = 1.05 + place * 0.13;
      const q = outCubic(seg(t, from, from + 0.4)) * (1 - inOut(seg(t, from + 1.15, from + 1.55)));
      if (q <= 0.002) return;
      const { box } = grid;
      const w = lerp(cw, hero.width, q);
      const h = w * 1.5;
      const cx = clamp(hero.cell.x + cw / 2, Math.max(12, box.x) + w / 2, Math.min(scene.W - 12, box.x + box.w) - w / 2);
      const cy = clamp(hero.cell.y + ch / 2, box.y + h / 2 - 8, Math.max(box.y + h / 2 - 8, box.y + box.h - h / 2 + 8));
      const x = lerp(hero.cell.x, cx - w / 2, q);
      const y = lerp(hero.cell.y, cy - h / 2, q);
      ctx.globalAlpha = q * 0.8;
      ctx.fillStyle = palette.black;
      ctx.fillRect(x - 5, y - 5, w + 10, h + 10);
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.shadowColor = glow[hero.film];
      ctx.shadowBlur = w * 0.35 * scene.dpr * q;
      ctx.fillStyle = full[hero.film];
      ctx.globalAlpha = q * 0.8;
      ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      ctx.restore();
      drawPoster(ctx, scene, hero.film, x, y, w, h, { alpha: Math.min(1, q * 1.6), title: true });
    });

    // Which rating is coming up, and how many films it is.
    let turn = -1;
    let latest = -Infinity;
    tierAt.forEach((at, index) => {
      if (Number.isFinite(at) && counts[index] > 0 && t >= at - 0.05 && at >= latest) {
        latest = at;
        turn = index;
      }
    });
    if (turn >= 0) {
      const alpha = seg(t, tierAt[turn] - 0.05, tierAt[turn] + 0.2) * (1 - seg(t, 5.0, 5.4));
      const y = Math.min(scene.H - (scene.phone ? 34 : 28 * scene.scale), grid.box.y + grid.box.h + (scene.phone ? 46 : 58 * scene.scale));
      const size = scene.phone ? 26 : clamp(scene.W * 0.026, 30 * scene.scale, 52 * scene.scale);
      const x = Math.max(scene.phone ? 16 : 24, grid.box.x);
      words(ctx, scene, names[turn], x, y, size, { alpha, serif: true });
      ctx.font = fontOf(scene, size, { serif: true });
      const width = ctx.measureText(names[turn]).width;
      words(ctx, scene, `${formatCount(counts[turn])} ${counts[turn] === 1 ? "film" : "films"}`, x + width + 14, y, (scene.phone ? 13 : 15) * (scene.phone ? 1 : scene.scale), { alpha: alpha * 0.7 });
    }

    // The card's own strip comes up over the lines where they landed.
    drawPrintAt(ctx, scene, F, arrived);
  }

  return { seconds: REVEAL_SHEET_SECONDS, render, dispose: () => (baked = null) };
}

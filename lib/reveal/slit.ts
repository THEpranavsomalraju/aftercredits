import { GREY, SILVER } from "@/lib/card/colour";
import { LINE_INSET } from "@/lib/card/draw";
import { stars } from "@/lib/card/words";
import { REVEAL_SLIT_POSTER_UNEVEN_MAX, REVEAL_SLIT_SECONDS, REVEAL_SLIT_SMALLEST_SHARE, REVEAL_SLIT_TRIAL_MAX_MS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { paceAfter, type Pace } from "./choose";
import type { LanePosters } from "./lane-posters";
import { ATLAS_ROWS, atlasWidth, cropOf, focusOf, gainOf, heroOf, lanesOf, laneWidthOf, nearestWithPoster, posterOrder, wholeLane } from "./lanes";
import { clamp, cutToFit, drawPoster, drawPrintAt, faded, fontOf, inOut, lerp, outCubic, over as laidOver, posterWidth, seg, smooth, words, type Outline, type Scene } from "./scene";
import type { Reveal } from "./sheet";

// The slit-scan (#287, #311), for laptops and desktops. The technique: artwork slides behind a narrow slit while
// the camera tracks toward it with the shutter open, so each point of the slit is pulled into a streak, and the
// streaks make two planes of light that meet at a seam. Here the artwork behind the slit is the person's own
// posters. One poster first, so the rule is seen. Then every film they have logged, side by side behind the one
// slit, each a lane of its own poster: a floor and a ceiling of streaks. The camera then reaches the slit, the
// slit opens, and the posters themselves are there to be read. Last, each poster closes to the one row the slit
// saw of it, which is a line, and the lines are the print on the card.

/** How tall the picture of all lanes counts as when it runs past the slit, in rows. It is kept shorter than that. */
const LANES_H = 1024;
/** In the picture of all lanes, a poster from top to bottom is this many rows, and the same poster turned over follows it. */
const HALF = ATLAS_ROWS / 2;
/** The artwork for one film: its poster, and under it the same poster turned over, so its run past the slit has no seam. */
const POSTER_W = 512;
const POSTER_H = 768;
/** How far apart, in texture rows, two depths stand. */
const DEPTH = 190;
/** The widest the picture is drawn, in canvas pixels. Past this it is enlarged: streaks of light lose nothing by it. */
const WIDEST = 2200;
/** A lane at least this many pixels wide on the screen is drawn from its poster itself, and a narrower one from the picture of all lanes. */
const POSTER_FROM = 7;
/** A lane with no poster borrows the nearest poster's light and dark at this size, which leaves no picture in it. */
const SOFT_W = 9;
const SOFT_H = 14;
/** How much of a poster's height is left when it has closed to a line: the row the slit saw. */
const CLOSED = 0.02;
/** Setting up is done a little at a time, each piece no longer than this many milliseconds, so nothing stalls. */
const SLICE_MS = 6;

/** When things happen, in seconds from the start. */
const AT = {
  /** The slit closes over the one poster. */
  shut: [0.95, 1.75],
  /** The poster's own streaks grow out of the slit. */
  grow: [1.75, 3.1],
  /** The view opens from the one film to every film. */
  open: [3.3, 5.0],
  /** The camera reaches the slit: the run brakes, the slit opens, and the posters behind it are seen. */
  arrive: [7.9, 9.3],
  /** Each poster closes to the row the slit saw, the view draws back to the whole strip, and the lanes stand as its lines. */
  resolve: [10.25, 12.2],
  /** The card's own strip takes their place. */
  print: [11.85, 12.4],
};

/** The words, low on the left: from when to when, in seconds. */
const SAID = (films: number): [number, number, string][] => [
  [1.15, 2.9, "One film, behind a slit."],
  [3.0, 4.6, "Pull it toward you and its colours streak."],
  [4.9, 6.5, `Now all ${formatCount(films)} you’ve logged.`],
  [6.6, 8.0, "The higher rated burn brighter."],
  [8.9, 10.3, "Every streak is a poster."],
  [10.6, 12.0, "Each one closes to a line."],
];

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`;

/**
 * One plane pair, a pixel at a time. A pixel at distance d from the seam shows the artwork as the slit saw it when
 * the camera was at the depth that distance stands for: near the edge of the screen a few moments are stretched
 * long, near the seam many are pressed together. Where many rows share a pixel a softer copy of the artwork is
 * read, so nothing shimmers. Every edge of a plane is soft, and a little noise keeps the dark gradients from banding.
 */
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uTex, uFar, uTexB, uFarB;
uniform vec2 uRes, uT, uWipe;
uniform float uCx, uCy, uG0, uYN, uS0, uSN, uTravel, uZK, uShift, uA, uFog, uVMax, uSoft, uSoftFar, uRs, uMix;
out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = gl_FragCoord.xy / uRs;
  p.y = uRes.y - p.y;
  float dy = p.y - uCy, d = abs(dy), span = max(uYN - uG0, .001);
  float v = clamp((d - uG0) / span, 0., 1.);
  float sc = uS0 + (uSN - uS0) * v, z = uSN / sc;
  float tx = uT.x * .5 + (p.x - uCx) / sc + uShift;
  vec2 uv = vec2(tx / uT.x, (z * uZK + uTravel) / uT.y);
  float rowStep = uSN * (uSN - uS0) / span / (sc * sc) * uZK;
  float m = clamp((rowStep - 3.) / 6., 0., 1.);
  vec3 c = mix(texture(uTex, uv, -.4).rgb, texture(uFar, uv, -.4).rgb, m);
  // Posters that arrived after the start come up over the lanes that stood in for them.
  if (uMix > 0.) c = mix(c, mix(texture(uTexB, uv, -.4).rgb, texture(uFarB, uv, -.4).rgb, m), uMix);
  float soft = uSoft * sc / uS0;
  float side = smoothstep(0., soft, tx * sc) * smoothstep(0., soft, (uT.x - tx) * sc);
  float far = 1. - smoothstep(uYN * uVMax - uSoftFar, uYN * uVMax, d);
  float near = mix(1., smoothstep(uG0 - .75, uG0 + .75, d), clamp(uG0 / 1.5, 0., 1.));
  float wipe = uWipe.y < 0. ? 1. : 1. - smoothstep(uWipe.y, uWipe.y * 1.4 + 1., abs(tx - uWipe.x));
  float fog = mix(1., .04 + .96 * smoothstep(0., .16, v), uFog);
  float a = uA * side * far * near * wipe * fog;
  c += (hash(gl_FragCoord.xy) - .5) / 255.;
  o = vec4(max(c, 0.) * a, a);
}`;

const UNIFORMS = ["uTex", "uFar", "uTexB", "uFarB", "uRes", "uT", "uWipe", "uCx", "uCy", "uG0", "uYN", "uS0", "uSN", "uTravel", "uZK", "uShift", "uA", "uFog", "uVMax", "uSoft", "uSoftFar", "uRs", "uMix"] as const;

type Texture = { texture: WebGLTexture; w: number; h: number };
type Plane = {
  tex: Texture;
  far: Texture;
  /** The same artwork with late posters in it, and how far it has come up over the first, from 0 to 1. */
  next?: { tex: Texture; far: Texture; mix: number };
  cx: number;
  cy: number;
  g0: number;
  yN: number;
  s0: number;
  sN: number;
  travel: number;
  alpha: number;
  /** How far the artwork is moved sideways, in its own pixels, at every depth alike. */
  shift?: number;
  fog?: number;
  vMax?: number;
  soft: number;
  softFar: number;
  wipe?: [centre: number, half: number];
};

/** A canvas only this file draws on. The graphics card draws it, which makes the soft light on the lanes quick. */
function sheetOf(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext("2d")!];
}

/**
 * Smears a picture along its height only, the way an open shutter does: squeezed short. The graphics card
 * stretches it back as it draws, so the result is kept short, which is many times quicker to make than a full-size
 * one. A very short one is first made a few times taller, smoothly, so no steps show when it is stretched.
 */
function smear(source: HTMLCanvasElement, by: number): HTMLCanvasElement {
  const short = Math.max(2, Math.round(source.height / by));
  // Three copies end to end, so the smear wraps from the bottom of the picture to its top.
  const [small, smallCtx] = sheetOf(source.width, short * 3);
  smallCtx.imageSmoothingQuality = "medium";
  for (let k = 0; k < 3; k++) smallCtx.drawImage(source, 0, k * short, source.width, short);
  const [out, outCtx] = sheetOf(source.width, short < 64 ? short * 8 : short);
  outCtx.imageSmoothingQuality = "high";
  outCtx.drawImage(small, 0, short, source.width, short, 0, 0, out.width, out.height);
  return out;
}

/** Lets the browser draw and listen before the setting up goes on. */
const pause = () => new Promise<void>((done) => setTimeout(done, 0));

/** The poster the slit-scan starts from: the highest rated film that has one, and otherwise the highest rated. */
export function slitHero(scene: Pick<Scene, "card">): number {
  const { films } = scene.card;
  return heroOf(films, (film) => Boolean(films[film].poster));
}

/** The one poster the slit-scan starts from, at the size it is shown. */
export function slitPosters(scene: Outline): { film: number; width: number }[] {
  return [{ film: slitHero(scene), width: posterWidth(posterBox(scene).w * scene.dpr) }];
}

/** The posters the lanes are made of, the most visible first, each at the smallest size that looks right. */
export function slitLanePosters(scene: Outline): { film: number; width: number }[] {
  const { films } = scene.card;
  // The widest lanes are a little wider than the lane that shows a poster whole.
  const shown = beatLane(scene) * 1.3 * scene.dpr;
  return posterOrder(films, (film) => Boolean(films[film].poster)).map(({ film, near }) => ({ film, width: laneWidthOf(near, shown, posterWidth) }));
}

function posterBox(scene: Pick<Scene, "H" | "scale">): { w: number; h: number } {
  const h = clamp(scene.H * 0.44, 200, 560 * scene.scale);
  return { w: (h * 2) / 3, h };
}

/** How wide a lane that shows its poster whole is on the screen, at the moment the posters are read. */
function beatLane(scene: Pick<Scene, "W" | "H" | "scale">): number {
  return Math.min(clamp(scene.W * 0.105, 110 * scene.scale, 190 * scene.scale), scene.H * 0.24);
}

export type SlitCanvases = { gl: HTMLCanvasElement; back: HTMLCanvasElement };

/**
 * Sets the slit-scan up: compiles its program, makes its artwork from the posters that have arrived, and tries a
 * few frames to see how fast this graphics card draws them. Null when it cannot run well here, and the contact
 * sheet should play instead. `onGiveUp` is called if it stops keeping up while it plays, or loses the graphics
 * card. Posters that arrive later are taken up as they come.
 */
export async function makeSlit(scene: Scene, canvases: SlitCanvases, lanePosters: LanePosters, onGiveUp: () => void): Promise<Reveal | null> {
  const { W, H, card, palette, layout } = scene;
  const { films } = card;
  const glCanvas = canvases.gl;
  const gl = glCanvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  const backOrNone = canvases.back.getContext("2d");
  if (!gl || !backOrNone) return null;
  const back = backOrNone;
  const widthOrNone = atlasWidth(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  if (widthOrNone === null) return null;
  /** How wide the picture of all lanes is. */
  const A = widthOrNone;

  const shader = (type: number, source: string) => {
    const made = gl.createShader(type)!;
    gl.shaderSource(made, source);
    gl.compileShader(made);
    return made;
  };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  gl.bindVertexArray(gl.createVertexArray());
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const sharper = gl.getExtension("EXT_texture_filter_anisotropic");
  /** `height` is how tall the picture counts as when it runs past the slit: a smeared one is kept shorter than it is. */
  const upload = (canvas: HTMLCanvasElement, height = canvas.height, into?: Texture): Texture => {
    const texture = into?.texture ?? gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return { texture, w: canvas.width, h: height };
  };

  // ---- The artwork for the one film ----
  const hero = slitHero(scene);
  const poster = posterBox(scene);
  // Its poster, then the same poster turned over.
  const [art, artCtx] = sheetOf(POSTER_W, POSTER_H * 2);
  let posterTex: Texture | undefined, posterFar: Texture | undefined;
  let uneven = 0;
  /** True once the one film's artwork is made from its poster, and not from the tile that stands in for one. */
  let fromPoster = scene.posters.get(hero) !== null;
  const makeArt = () => {
    artCtx.clearRect(0, 0, POSTER_W, POSTER_H * 2);
    drawPoster(artCtx, { ...scene, scale: 1 }, hero, 0, 0, POSTER_W, POSTER_H, { title: true });
    artCtx.save();
    artCtx.translate(0, POSTER_H * 2);
    artCtx.scale(1, -1);
    drawPoster(artCtx, { ...scene, scale: 1 }, hero, 0, 0, POSTER_W, POSTER_H);
    artCtx.restore();
    posterTex = upload(smear(art, 3), art.height, posterTex);
    posterFar = upload(smear(art, 48), art.height, posterFar);
    // How unevenly lit the poster is from top to bottom, from 0 to 1. Its streaks run past the eye, so a poster that
    // is part white and part black would pulse; one like that is shown dimmer, further down.
    const bandsCtx = sheetOf(24, 48)[1];
    bandsCtx.imageSmoothingQuality = "high";
    bandsCtx.drawImage(art, 0, 0, POSTER_W, POSTER_H, 0, 0, 24, 48);
    const data = bandsCtx.getImageData(0, 0, 24, 48).data;
    const light = Array.from({ length: 6 }, (_, band) => {
      let sum = 0;
      for (let k = band * 8 * 24 * 4; k < (band + 1) * 8 * 24 * 4; k += 4) sum += 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2];
      return sum / (8 * 24 * 255);
    });
    uneven = Math.max(...light) - Math.min(...light);
  };
  try {
    makeArt();
  } catch {
    // A poster the graphics card may not read. The contact sheet draws posters without it.
    return null;
  }
  if (!posterTex || !posterFar) return null;
  // Made again later, the artwork goes into these same two pictures.
  const [heroTex, heroFar] = [posterTex, posterFar];

  // ---- The artwork for every film: one picture, every film a lane as wide as its line, made of its own poster ----
  const lanes = lanesOf(films.map((_, index) => ({ u: scene.lines[index].u, w: layout.boxes[index].w / layout.frame.w })), A);
  /** The width of a lane that shows its poster whole, in the picture's pixels. */
  const whole = wholeLane(lanes[0].w, films[0].rating);
  const crops = lanes.map((lane) => cropOf(lane.w / whole));
  const [sheet, sheetCtx] = sheetOf(A, ATLAS_ROWS);
  sheetCtx.imageSmoothingQuality = "high";
  // A lane with no poster borrows the light and dark of the nearest poster, made very soft, so it is no picture of
  // that other film. It is drawn small first, which is what softens it.
  const [soft, softCtx] = sheetOf(SOFT_W, SOFT_H);
  softCtx.imageSmoothingQuality = "high";
  let softOf = -1;
  let nearest = nearestWithPoster(films.map((_, index) => lanePosters.get(index) !== null));

  /** Draws one film's lane: its poster from top to bottom, then turned over. */
  const drawLane = (index: number) => {
    const { x, w } = lanes[index];
    if (w <= 0) return;
    const bitmap = lanePosters.get(index);
    const turned = (draw: () => void) => {
      draw();
      sheetCtx.save();
      sheetCtx.translate(0, ATLAS_ROWS);
      sheetCtx.scale(1, -1);
      draw();
      sheetCtx.restore();
    };
    if (bitmap) {
      const crop = crops[index];
      turned(() => sheetCtx.drawImage(bitmap, crop.x * bitmap.width, crop.y * bitmap.height, crop.w * bitmap.width, crop.h * bitmap.height, x, 0, w, HALF));
      return;
    }
    const { colour } = films[index];
    const plain = colour === SILVER || colour === GREY;
    const from = nearest[index];
    const lent = from === null ? null : lanePosters.get(from);
    if (lent && from !== null) {
      if (softOf !== from) {
        softCtx.drawImage(lent, 0, 0, SOFT_W, SOFT_H);
        softOf = from;
      }
      // Turned over against the lane it came from, so the two never rhyme.
      turned(() => sheetCtx.drawImage(soft, 0.5, SOFT_H - 0.5, SOFT_W - 1, 1 - SOFT_H, x, 0, w, HALF));
      // Its own colour over the borrowed light and dark. A film with no colour of its own is left without one.
      sheetCtx.globalCompositeOperation = "color";
      sheetCtx.fillStyle = plain ? palette.black : colour;
      sheetCtx.fillRect(x, 0, w, ATLAS_ROWS);
      sheetCtx.globalCompositeOperation = "source-over";
      sheetCtx.globalAlpha = plain ? 0.08 : 0.16;
      sheetCtx.fillStyle = plain ? palette.light : colour;
      sheetCtx.fillRect(x, 0, w, ATLAS_ROWS);
      sheetCtx.globalAlpha = 1;
      return;
    }
    // No poster anywhere yet, as on a slow line or when the image server cannot be reached: the film's colour,
    // lighter at the head. Where the head ends differs from lane to lane, so no band runs across them all.
    const head = HALF * (0.3 + 0.5 * (((index * 2654435761) >>> 0) / 4294967296));
    turned(() => {
      sheetCtx.fillStyle = laidOver(colour, 0.62, palette.black);
      sheetCtx.fillRect(x, 0, w, head);
      sheetCtx.fillStyle = laidOver(colour, 0.34, palette.black);
      sheetCtx.fillRect(x, head, w, HALF - head);
    });
  };

  let sliceStart = performance.now();
  const breathe = async () => {
    if (performance.now() - sliceStart < SLICE_MS) return;
    await pause();
    sliceStart = performance.now();
  };
  for (let index = 0; index < films.length; index++) {
    drawLane(index);
    await breathe();
  }

  // How bright each lane is for its rating: a row of black, more of it the lower the rating, laid over the lanes.
  const [gains, gainsCtx] = sheetOf(A, 1);
  films.forEach((film, index) => {
    gainsCtx.fillStyle = faded(palette.black, 1 - gainOf(film.rating));
    gainsCtx.fillRect(lanes[index].x, 0, lanes[index].w, 1);
  });
  await breathe();
  /** The lanes as the graphics card is given them: smeared along their run and graded by rating. */
  const smeared = (by: number): HTMLCanvasElement => {
    const canvas = smear(sheet, by);
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(gains, 0, 0, A, 1, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const NEAR = 5;
  const FAR = 100;
  // Two copies: the one being shown, and one for posters that arrive after the start to come up in.
  type Pair = { tex: Texture; far: Texture };
  const first: Pair = { tex: upload(smeared(NEAR), LANES_H), far: upload(smeared(FAR), LANES_H) };
  await pause();
  let shown = first;
  let spare: Pair | null = null;
  /** Posters have arrived that the graphics card has not been given yet. */
  let stale = false;
  /** The lanes being made again with them, a step a frame: the near picture, then the far one. */
  let making: { near: HTMLCanvasElement; tex?: Texture } | null = null;
  /** The new lanes coming up over the old: when it began, in milliseconds. */
  let rising: { pair: Pair; from: number } | null = null;
  let lastMade = 0;
  /** When each late poster arrived, in milliseconds, so it comes up and does not pop in. */
  const arrived = new Map<number, number>();
  let started = false;
  lanePosters.onArrive = (film) => {
    nearest[film] = film;
    drawLane(film);
    stale = true;
    if (started) arrived.set(film, performance.now());
  };
  // Anything that arrived while the lanes were being drawn.
  nearest = nearestWithPoster(films.map((_, index) => lanePosters.get(index) !== null));

  // ---- The run ----
  const heroLane = Math.max(lanes[hero].w, A / 300);
  const heroX = lanes[hero].x + lanes[hero].w / 2;
  // How fast the artwork runs past the slit: still, then gathering, then braking as the camera reaches the slit.
  const speed = (t: number) =>
    t < 1.7
      ? 0
      : t < 3.4
        ? 420 * smooth(seg(t, 1.7, 3.0))
        : t < 7.2
          ? lerp(420, 2300, Math.pow(seg(t, 3.4, 7.2), 1.6))
          : t < AT.arrive[0]
            ? 2300
            : 36 * (1 - seg(t, AT.resolve[0], AT.resolve[1])) + 2264 * Math.pow(1 - seg(t, AT.arrive[0], AT.arrive[1]), 2.4);
  const STEP = 1 / 120;
  const run = [0];
  for (let t = 0; t < REVEAL_SLIT_SECONDS + 0.1; t += STEP) run.push(run[run.length - 1] + speed(t) * STEP);
  const travelAt = (t: number) => {
    const place = clamp(t / STEP, 0, run.length - 2);
    const whole = Math.floor(place);
    return lerp(run[whole], run[whole + 1], place - whole);
  };
  const seam = Math.min(W * 0.5, 900 * scene.scale);
  const slit = 3 * scene.scale;
  const cx0 = W / 2;
  const cy0 = H / 2;
  /** The view's scale, in screen pixels to one pixel of the lanes: every lane in sight, and the posters read. */
  const sCruise = seam / A;
  // A short log that can be seen whole, or nearly, is shown whole, its posters as large as the screen has room for.
  const sRead = beatLane(scene) / whole;
  const sBeat = A * sRead <= W * 1.35 ? Math.min((W * 0.9) / A, (H * 0.4) / 1.5 / whole) : sRead;
  // How much wider the planes are at the screen's edge than at the seam. A short log has wide lanes, and with a
  // steep view only one or two of them would fill the screen, so its view is flatter and more of them are in it.
  const deepest = clamp(4 + films.length / 8, 5, 15);
  // What is in the middle of the screen when the posters are read: the whole strip when it fits, and otherwise the
  // films around the one chosen, kept inside their decade so the dark between two decades stays out of sight.
  const focus = focusOf(films, hero);
  const focusX = (() => {
    const half = W / 2 / sBeat;
    if (A * sBeat <= W * 0.92) return A / 2;
    const decade = scene.decades.find((one) => one.films.includes(focus))!.films;
    const [from, to] = [lanes[decade[0]].x, lanes[decade[decade.length - 1]].x + lanes[decade[decade.length - 1]].w];
    return to - from >= 2 * half ? clamp(lanes[focus].x + lanes[focus].w / 2, from + half, to - half) : clamp((from + to) / 2, half, A - half);
  })();

  // ---- Drawing ----
  let share = Math.min(1, WIDEST / (W * scene.dpr));
  const smallest = Math.min(share, REVEAL_SLIT_SMALLEST_SHARE);
  const size = () => {
    glCanvas.width = Math.max(1, Math.round(W * scene.dpr * share));
    glCanvas.height = Math.max(1, Math.round(H * scene.dpr * share));
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  };
  size();
  const bind = (slot: number, name: "uTex" | "uFar" | "uTexB" | "uFarB", texture: Texture) => {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, texture.texture);
    gl.uniform1i(at[name], slot);
  };
  const planes = (list: Plane[]) => {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (const plane of list) {
      if (plane.alpha <= 0.004 || plane.yN - plane.g0 <= 0.5) continue;
      bind(0, "uTex", plane.tex);
      bind(1, "uFar", plane.far);
      bind(2, "uTexB", plane.next?.tex ?? plane.tex);
      bind(3, "uFarB", plane.next?.far ?? plane.far);
      gl.uniform1f(at.uMix, plane.next?.mix ?? 0);
      gl.uniform2f(at.uRes, W, H);
      gl.uniform2f(at.uT, plane.tex.w, plane.tex.h);
      // The picture's own pixels for each pixel of the screen.
      gl.uniform1f(at.uRs, glCanvas.width / W);
      gl.uniform1f(at.uCx, plane.cx);
      gl.uniform1f(at.uCy, plane.cy);
      gl.uniform1f(at.uG0, plane.g0);
      gl.uniform1f(at.uYN, plane.yN);
      gl.uniform1f(at.uS0, plane.s0);
      gl.uniform1f(at.uSN, plane.sN);
      gl.uniform1f(at.uTravel, plane.travel % (plane.tex.h * 64));
      gl.uniform1f(at.uZK, DEPTH);
      gl.uniform1f(at.uShift, plane.shift ?? 0);
      gl.uniform1f(at.uA, plane.alpha);
      gl.uniform1f(at.uFog, plane.fog ?? 1);
      gl.uniform1f(at.uVMax, plane.vMax ?? 1);
      gl.uniform1f(at.uSoft, plane.soft);
      gl.uniform1f(at.uSoftFar, plane.softFar);
      gl.uniform2f(at.uWipe, plane.wipe?.[0] ?? 0, plane.wipe?.[1] ?? -1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };

  let pace: Pace = { slow: 0, share, stuck: 0 };
  let last = 0;
  let over = false;
  const lost = () => {
    over = true;
    onGiveUp();
  };
  function dispose() {
    glCanvas.removeEventListener("webglcontextlost", lost);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    lanePosters.dispose();
  }

  // A few frames of the fullest moment, to warm the program up and to see how long one takes here. The picture is
  // made smaller until a frame is quick, and if it is slow even at the smallest size this is not the screen for it.
  const fullest: Plane = { ...shown, cx: cx0, cy: cy0, g0: slit, yN: H / 2 + 2, s0: sCruise, sN: sCruise * 15, travel: 5000, alpha: 1, soft: 24, softFar: 2 };
  const pixel = new Uint8Array(4);
  const trial = () => {
    planes([fullest, { ...fullest, tex: heroTex, far: heroFar, alpha: 0.5 }]);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  trial();
  for (;;) {
    const started = performance.now();
    for (let k = 0; k < 4; k++) trial();
    const each = (performance.now() - started) / 4;
    if (each <= REVEAL_SLIT_TRIAL_MAX_MS) break;
    if (share <= smallest) {
      // The posters are kept: the contact sheet that plays instead fetches its own.
      glCanvas.removeEventListener("webglcontextlost", lost);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    share = Math.max(smallest, share * 0.7);
    size();
  }
  gl.clear(gl.COLOR_BUFFER_BIT);
  pace = { slow: 0, share, stuck: 0 };
  glCanvas.addEventListener("webglcontextlost", lost);

  /**
   * Takes up posters that arrived after the lanes were made, a step a frame so no frame is long. Before the lanes
   * are in sight the new picture simply takes the old one's place. Once they are, it comes up over it.
   */
  function takeUp(t: number, now: number): Plane["next"] {
    if (rising) {
      const mix = smooth(seg(now, rising.from, rising.from + 450));
      if (mix < 1) return { ...rising.pair, mix };
      spare = shown;
      shown = rising.pair;
      rising = null;
    }
    if (making) {
      if (!making.tex) making.tex = upload(making.near, LANES_H, spare?.tex);
      else {
        const pair: Pair = { tex: making.tex, far: upload(smeared(FAR), LANES_H, spare?.far) };
        making = null;
        spare = null;
        if (t < AT.open[0] - 0.15) {
          spare = shown;
          shown = pair;
        } else rising = { pair, from: now };
      }
    } else if (stale && now - lastMade > 300 && t < AT.resolve[0]) {
      stale = false;
      lastMade = now;
      making = { near: smeared(NEAR) };
    }
    return undefined;
  }

  type View = {
    /** Where the middle of the strip is on the screen, and how many of the screen's pixels one pixel of the lanes is. */
    centre: number;
    s: number;
    /** The middle of the slit, and half its height. */
    cy: number;
    g0: number;
    /** How much of each poster's height the slit shows, from the row it saw of it to all of it. */
    rows: number;
    alpha: number;
    /** How far the lanes are graded by rating, from 0, every poster as it is, to 1. */
    graded: number;
  };

  /** What is behind the slit once it opens: the posters themselves, side by side, each in its lane. */
  function drawBehind(ctx: CanvasRenderingContext2D, view: View, now: number) {
    const { centre, s, cy, g0, rows, alpha } = view;
    if (alpha <= 0.004) return;
    const xOf = (tx: number) => centre + (tx - A / 2) * s;
    const [from, to] = [clamp(A / 2 - centre / s, 0, A), clamp(A / 2 + (W - centre) / s, 0, A)];
    if (to - from <= 0) return;
    const [top, tall] = [cy - g0, g0 * 2];
    ctx.save();
    ctx.beginPath();
    ctx.rect(xOf(from), top, (to - from) * s, tall);
    ctx.clip();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingQuality = "high";
    // Every lane in sight, from the picture of all lanes. This is all there is to see of a narrow lane.
    const span = Math.max(HALF * rows, 0.5);
    ctx.drawImage(sheet, from, (HALF - span) / 2, to - from, span, xOf(from), top, (to - from) * s, tall);
    // A lane wide enough to be read is drawn from its poster itself.
    let index = 0;
    for (let low = 0, high = lanes.length - 1; low <= high; ) {
      const mid = (low + high) >> 1;
      if (lanes[mid].x + lanes[mid].w <= from) low = mid + 1;
      else {
        index = mid;
        high = mid - 1;
      }
    }
    const hair = clamp(scene.scale * 1.5 * (1 - view.graded), 0, 2);
    for (; index < lanes.length && lanes[index].x < to; index++) {
      const lane = lanes[index];
      const wide = lane.w * s;
      if (wide < POSTER_FROM) continue;
      const x = xOf(lane.x);
      const bitmap = lanePosters.get(index);
      const sharp = smooth(seg(wide, POSTER_FROM, POSTER_FROM * 2));
      if (bitmap) {
        const came = arrived.get(index);
        const crop = crops[index];
        const high = crop.h * bitmap.height * rows;
        ctx.globalAlpha = alpha * sharp * (came === undefined ? 1 : smooth(seg(now, came, came + 450)));
        ctx.drawImage(bitmap, crop.x * bitmap.width, (crop.y + crop.h / 2) * bitmap.height - high / 2, crop.w * bitmap.width, high, x, top, wide, tall);
      } else if (wide >= 80 * scene.scale && rows > 0.6) {
        // A film with no poster to show is named, on its lane of soft colour.
        const size = Math.min(wide * 0.1, 17 * scene.scale);
        ctx.globalAlpha = alpha * seg(rows, 0.6, 1) * 0.9;
        ctx.font = fontOf(scene, size, { serif: true, weight: 500 });
        ctx.fillStyle = palette.light;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        ctx.fillText(cutToFit(ctx, films[index].title, wide * 0.84), x + wide * 0.08, top + tall - size * 1.1);
      }
      // A hair of dark between two posters that can be read, as between two frames.
      if (hair > 0 && wide >= 28) {
        ctx.globalAlpha = alpha * smooth(seg(wide, 28, 56));
        ctx.fillStyle = palette.black;
        ctx.fillRect(x - hair / 2, top, hair, tall);
        ctx.fillRect(x + wide - hair / 2, top, hair, tall);
      }
    }
    if (view.graded > 0) {
      ctx.globalAlpha = alpha * view.graded;
      ctx.drawImage(gains, from, 0, to - from, 1, xOf(from), top, (to - from) * s, tall);
    }
    ctx.restore();
  }

  function render(ctx: CanvasRenderingContext2D, t: number) {
    const F = scene.F;
    started = true;
    back.clearRect(0, 0, W, H);
    const printed = smooth(seg(t, AT.print[0], AT.print[1]));
    if (over || printed >= 1) {
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
      return drawPrintAt(ctx, scene, F);
    }
    // A slow machine gets a smaller picture, enlarged, before it gets a slower one.
    const now = performance.now();
    if (last > 0 && t > AT.grow[0] && t < AT.resolve[0]) {
      const next = paceAfter(pace, now - last);
      if (next.giveUp) return lost();
      if (next.share !== pace.share) {
        share = next.share;
        size();
      }
      pace = next;
    }
    last = now;
    const next = takeUp(t, now);
    // On a slow line the one poster can arrive after the start. Its streaks are made again from it, before they show.
    if (!fromPoster && scene.posters.get(hero)) {
      fromPoster = true;
      try {
        makeArt();
      } catch {
        // It stays the tile of the film's colour.
      }
    }

    const travel = travelAt(t);
    const arrive = inOut(seg(t, AT.arrive[0], AT.arrive[1]));
    const resolve = inOut(seg(t, AT.resolve[0], AT.resolve[1]));
    const PW = poster.w;
    const PH = poster.h;

    // ---- One film: the poster, the slit closing over it, the poster sliding behind the slit ----
    const pin = outCubic(seg(t, 0.1, 0.8));
    const shut = inOut(seg(t, AT.shut[0], AT.shut[1]));
    const gone = seg(t, 2.0, 2.7);
    if (gone < 1 && pin > 0) {
      const top = cy0 - PH / 2 + (1 - pin) * 14;
      // The poster stands behind the planes, so it is drawn on the canvas under them.
      drawPoster(back, scene, hero, cx0 - PW / 2, top, PW, PH, { alpha: pin * (1 - gone) * lerp(1, 0.13, shut), title: true });
      if (shut > 0) {
        // What the slit lets through, bright, and moving once the pull starts.
        const slide = (travel * (PH / POSTER_H) * 0.5) % (PH * 2);
        ctx.save();
        ctx.globalAlpha = shut * (1 - smooth(seg(t, 2.6, 3.3)));
        ctx.drawImage(art, 0, (POSTER_H / 2 + slide * (POSTER_H / PH)) % (POSTER_H * 2 - (slit * 2 * POSTER_H) / PH), POSTER_W, slit * 2 * (POSTER_H / PH), cx0 - PW / 2, cy0 - slit, PW, slit * 2);
        ctx.restore();
        const reach = lerp(PW * 0.5, PW * 0.5 + 70 * scene.scale, outCubic(shut));
        ctx.globalAlpha = shut * 0.5 * (1 - seg(t, 3.2, 3.9));
        ctx.fillStyle = palette.light;
        ctx.fillRect(cx0 - reach, cy0 - slit - 1.5, reach * 2, 1);
        ctx.fillRect(cx0 - reach, cy0 + slit + 0.5, reach * 2, 1);
        ctx.globalAlpha = 1;
      }
      const named = seg(t, 0.45, 0.85) * (1 - seg(t, 1.7, 2.1));
      const under = top + PH + 36 * scene.scale;
      const film = films[hero];
      words(ctx, scene, film.title, cx0, under, 22 * scene.scale, { alpha: named, serif: true, align: "center" });
      words(ctx, scene, `${film.year} · ${film.rating === null ? "Not rated" : stars(film.rating)}`, cx0, under + 24 * scene.scale, 15 * scene.scale, { alpha: named * 0.7, align: "center" });
    }

    // ---- The view ----
    const open = inOut(seg(t, AT.open[0], AT.open[1]));
    const sHero = PW / heroLane;
    const sFlat = F.w / A;
    const deep = lerp(Math.min(7, deepest), deepest, inOut(seg(t, 3.0, 6.4))) * (1 + 0.2 * smooth(seg(t, 6.0, 8.0)));
    const s0c = Math.exp(lerp(Math.log(sHero), Math.log(sCruise), open));
    // While the posters are read the camera still creeps in a little, so nothing ever stands dead still.
    const held = sBeat * (1 + 0.03 * seg(t, AT.arrive[1], AT.resolve[0]));
    const s = Math.exp(lerp(lerp(Math.log(s0c), Math.log(held), arrive), Math.log(sFlat), resolve));
    // The one film's lane starts in the middle of the screen and glides to its place among the rest. The glide is
    // even on the screen, whatever the view's scale is doing, so the poster over it never runs off and back. The
    // same holds later for the films the camera closes in on, and for the way back out to the whole strip.
    const aside = lerp(0, (heroX - A / 2) * sCruise, open);
    const middle = lerp(lerp(cx0 + (focusX - A / 2) * sCruise, cx0, arrive), F.x + (F.w * focusX) / A, resolve);
    // The planes always fan out from the middle of the screen, and in the end from the middle of the strip. What
    // moves is the artwork behind the slit: `shift` is how far, in the lanes' own pixels.
    const cx = lerp(cx0, F.x + F.w / 2, resolve);
    const shift = t < AT.arrive[0] ? heroX - A / 2 - aside / s0c : focusX - A / 2 - (middle - cx) / s;
    // The camera closes in on the posters far more than the streaks can follow and still be streaks: a lane a
    // hundred times its width is one flat colour. So the planes close in only a little, on the middle of the strip, and hold.
    const sPlanes = Math.min(s, Math.max(sCruise, sFlat) * 1.8);
    const shiftPlanes = t < AT.arrive[0] ? shift : 0;
    /** Where the middle of the strip is on the screen, at the slit. */
    const centre = cx - shift * s;
    // The slit opens as far as a poster is tall, and in the end is the strip's own height.
    const tall = whole * s * 1.5;
    const opened = Math.max(slit, (tall / 2) * smooth(seg(arrive, 0.08, 0.92)));
    const g0 = lerp(opened, (F.h * (1 - 2 * LINE_INSET)) / 2, resolve);
    const cy = lerp(cy0, F.y + F.h / 2, resolve);
    const yN = Math.max(cy, H - cy) + 2;

    const list: Plane[] = [];
    // Every film. It spreads outward from the one film's own lane as the view opens, so nothing is laid over
    // anything else: the one poster's streaks narrow to their lane while its neighbours arrive on both sides.
    // They come up over most of a second: a film rated five has a bright lane, and it must not arrive all at once.
    const all = smooth(seg(t, AT.open[0] - 0.1, AT.open[0] + 0.7));
    if (all > 0) {
      // How far the other films reach from the one film's lane, measured on the screen and growing at one steady
      // rate, so the screen fills with their light evenly and never in a rush. By the end it is past every edge.
      const spread = lerp(PW * 0.5, W * 0.85, seg(t, AT.open[0], AT.open[1] - 0.3)) / s0c;
      list.push({
        ...shown,
        next,
        cx,
        cy,
        g0,
        yN,
        shift: shiftPlanes,
        s0: sPlanes,
        sN: sPlanes * deep,
        travel,
        // Once the posters are there to be read, the streaks step back, and they are gone before the lines land.
        alpha: all * lerp(1, 0.38, arrive) * (1 - smooth(seg(resolve, 0, 0.45))),
        soft: 22 * scene.scale,
        softFar: 3,
        wipe: [heroX, t < AT.open[1] ? spread : -1],
      });
    }
    // The one film. Its planes stand exactly over its own lane among the rest, and give way once that lane is narrow.
    const one = seg(t, AT.grow[0], AT.grow[0] + 0.35) * (1 - smooth(seg(open, 0.72, 1)));
    if (one > 0) {
      const scale = (PW / POSTER_W) * (s0c / sHero);
      const grown = smooth(seg(t, AT.grow[0], AT.grow[1]));
      // Its planes fan out from the middle of the screen, as the lanes do, so at every depth they stand on the
      // film's own lane as it glides to its place among the rest.
      list.push({ tex: heroTex, far: heroFar, cx: cx0, cy: cy0, g0: slit, yN: Math.max(cy0, H - cy0) + 2, s0: scale, sN: scale * deep, travel: travel + POSTER_H / 2, alpha: one * 0.95 * Math.min(1, REVEAL_SLIT_POSTER_UNEVEN_MAX / Math.max(uneven, 0.01)), shift: -aside / scale, vMax: grown, soft: lerp(PW * 0.05, 1.5, open), softFar: lerp(H * 0.16, 3, grown) });
    }
    planes(list);

    // ---- Behind the slit: the posters, and then the lines they close to ----
    const behind = smooth(seg(arrive, 0, 0.22));
    if (behind > 0) {
      const rows = Math.min(1, (opened * 2) / tall) * Math.exp(lerp(0, Math.log(CLOSED), resolve));
      drawBehind(back, { centre, s, cy, g0, rows, alpha: behind, graded: smooth(seg(resolve, 0.1, 0.7)) }, now);
      // The lips of the slit.
      const lips = behind * 0.3 * (1 - smooth(seg(resolve, 0, 0.5)));
      if (lips > 0) {
        back.globalAlpha = lips;
        back.fillStyle = palette.light;
        back.fillRect(0, cy - g0 - 1, W, 1);
        back.fillRect(0, cy + g0, W, 1);
        back.globalAlpha = 1;
      }
    }

    // The seam: the slit itself, a thin line of light the planes run out of.
    const lit = seg(t, AT.grow[0], AT.grow[0] + 0.65) * (1 - behind);
    if (lit > 0) {
      const half = lerp(PW / 2, Math.min(W, A * s) / 2, smooth(seg(t, AT.open[0], AT.open[1]))) + 30 * scene.scale;
      const line = ctx.createLinearGradient(cx0 - half, 0, cx0 + half, 0);
      line.addColorStop(0, faded(palette.burn, 0));
      line.addColorStop(0.2, faded(palette.burn, 0.5));
      line.addColorStop(0.8, faded(palette.burn, 0.5));
      line.addColorStop(1, faded(palette.burn, 0));
      ctx.globalAlpha = lit * 0.55;
      ctx.fillStyle = line;
      ctx.fillRect(cx0 - half, cy - 1, half * 2, 2);
      ctx.globalAlpha = 1;
    }

    // The decades, named along the seam where each one's first lane leaves the slit. They stand still and read.
    const naming = 1 - seg(t, AT.arrive[0] - 0.45, AT.arrive[0]);
    if (t > AT.open[1] - 0.2 && naming > 0) {
      const px = 15 * scene.scale;
      let lastRight = -Infinity;
      scene.decades.forEach((decade, place) => {
        const alpha = outCubic(seg(t, AT.open[1] + place * 0.09, AT.open[1] + 0.45 + place * 0.09)) * naming;
        if (alpha <= 0) return;
        const x = centre + (lanes[decade.films[0]].x - A / 2) * s;
        // A decade with no room for its name is left out, mark and all: a mark alone would stand in the next name.
        if (x < lastRight + 10 * scene.scale) return;
        ctx.globalAlpha = alpha * 0.5;
        ctx.fillStyle = palette.light;
        ctx.fillRect(Math.round(x), cy + slit + 3 * scene.scale, 1, 14 * scene.scale);
        ctx.globalAlpha = 1;
        words(ctx, scene, decade.name, x + 5 * scene.scale, cy + slit + 16 * scene.scale, px, { alpha: alpha * 0.8 });
        ctx.font = fontOf(scene, px);
        lastRight = x + 5 * scene.scale + ctx.measureText(decade.name).width;
      });
    }

    // A few words, low on the left.
    for (const [from, to, said] of SAID(films.length)) {
      const alpha = smooth(seg(t, from, from + 0.35)) * (1 - smooth(seg(t, to - 0.3, to)));
      if (alpha <= 0) continue;
      const px = clamp(W * 0.019, 22 * scene.scale, 34 * scene.scale);
      ctx.save();
      ctx.shadowColor = faded(palette.black, 0.95);
      ctx.shadowBlur = 16 * scene.dpr;
      for (let pass = 0; pass < 2; pass++) words(ctx, scene, said, Math.max(28, W * 0.04), H - 54 * scene.scale + (1 - alpha) * 6, px, { alpha, serif: true });
      ctx.restore();
    }

    // The lanes stand as lines on the strip. The card's own strip takes their place.
    drawPrintAt(ctx, scene, F, printed);
  }

  return { seconds: REVEAL_SLIT_SECONDS, render, dispose };
}

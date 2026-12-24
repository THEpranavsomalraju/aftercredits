import { fromHex, GREY, SILVER, toHsl } from "@/lib/card/colour";
import { glowColour, glowOf } from "@/lib/card/glow";
import { stars } from "@/lib/card/words";
import { RATING_MAX, REVEAL_SLIT_POSTER_UNEVEN_MAX, REVEAL_SLIT_SECONDS, REVEAL_SLIT_SMALLEST_SHARE, REVEAL_SLIT_TRIAL_MAX_MS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { paceAfter, type Pace } from "./choose";
import { clamp, drawPoster, drawPrintAt, faded, fontOf, inOut, lerp, outCubic, posterWidth, seg, smooth, words, type Outline, type Scene } from "./scene";
import type { Reveal } from "./sheet";

// The slit-scan (#287), for laptops and desktops. The technique: artwork slides behind a narrow slit while the
// camera tracks toward it with the shutter open, so each point of the slit is pulled into a streak, and the streaks
// make two planes of light that meet at a seam. Here the artwork behind the slit is the person's own films. One
// poster first, so the rule is seen. Then every film they have logged, side by side behind the one slit: a floor
// and a ceiling of streaks in their films' colours. The planes then fold flat, and are the print on the card.

/** The artwork for the whole log, in texture pixels: every film a lane as wide as its line on the strip. */
const LANES_W = 2048;
const LANES_H = 1024;
/** The artwork for one film: its poster, and under it the same poster turned over, so its run past the slit has no seam. */
const POSTER_W = 512;
const POSTER_H = 768;
/** How far apart, in texture rows, two depths stand. */
const DEPTH = 190;
/** The widest the picture is drawn, in canvas pixels. Past this it is enlarged: streaks of light lose nothing by it. */
const WIDEST = 2200;

/** When things happen, in seconds from the start. */
const AT = {
  /** The slit closes over the one poster. */
  shut: [0.95, 1.75],
  /** The poster's own streaks grow out of the slit. */
  grow: [1.75, 3.1],
  /** The view opens from the one film to every film. */
  open: [3.3, 5.0],
  /** The planes fold flat onto the strip, and then the card's own strip takes their place. */
  fold: [8.15, 10.5],
  swap: [10.45, 10.7],
};

/** The words, low on the left: from when to when, in seconds. */
const SAID = (films: number): [number, number, string][] => [
  [1.15, 2.9, "One film, behind a slit."],
  [3.0, 4.6, "Pull it toward you and its colours streak."],
  [4.9, 6.7, `Now all ${formatCount(films)} you’ve logged.`],
  [6.8, 8.3, "The higher rated burn brighter."],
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
uniform sampler2D uTex, uFar, uPrint;
uniform vec2 uRes, uT, uWipe;
uniform float uCx, uCy, uG0, uYN, uS0, uSN, uTravel, uZK, uShift, uA, uFlat, uFog, uVMax, uSoft, uSoftFar, uRs, uToPrint, uPH;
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
  float m = clamp((rowStep - 3.) / 6. + uFlat, 0., 1.);
  vec3 c = mix(texture(uTex, uv, -.4).rgb, texture(uFar, uv, -.4).rgb, m);
  if (uToPrint > 0.) c = mix(c, texture(uPrint, vec2(uv.x, .5 + dy / (2. * uPH))).rgb, uToPrint);
  float soft = uSoft * sc / uS0;
  float side = smoothstep(0., soft, tx * sc) * smoothstep(0., soft, (uT.x - tx) * sc);
  float far = 1. - smoothstep(uYN * uVMax - uSoftFar, uYN * uVMax, d);
  float near = mix(1., smoothstep(uG0 - .75, uG0 + .75, d), clamp(uG0 / 1.5, 0., 1.));
  float wipe = uWipe.y < 0. ? 1. : 1. - smoothstep(uWipe.y, uWipe.y * 1.4 + 1., abs(tx - uWipe.x));
  float fog = mix(1., .04 + .96 * smoothstep(0., .16, v), uFog);
  // As the planes become the print, what of them still stands past the strip's own height goes, so the print has no ghost.
  float past = mix(1., 1. - smoothstep(uPH - .75, uPH + .75, d), smoothstep(0., .6, uToPrint));
  float a = uA * side * far * near * wipe * fog * past;
  c += (hash(gl_FragCoord.xy) - .5) / 255.;
  o = vec4(max(c, 0.) * a, a);
}`;

const UNIFORMS = ["uTex", "uFar", "uPrint", "uRes", "uT", "uWipe", "uCx", "uCy", "uG0", "uYN", "uS0", "uSN", "uTravel", "uZK", "uShift", "uA", "uFlat", "uFog", "uVMax", "uSoft", "uSoftFar", "uRs", "uToPrint", "uPH"] as const;

type Texture = { texture: WebGLTexture; w: number; h: number };
type Plane = {
  tex: Texture;
  far: Texture;
  cx: number;
  cy: number;
  g0: number;
  yN: number;
  s0: number;
  sN: number;
  travel: number;
  alpha: number;
  shift?: number;
  flat?: number;
  fog?: number;
  vMax?: number;
  soft: number;
  softFar: number;
  wipe?: [centre: number, half: number];
  toPrint?: number;
  printHalf?: number;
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

/** A seeded run of numbers from 0 to 1, so the same log always streaks the same way. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The poster the slit-scan starts from: the highest rated film that has one, and otherwise the highest rated. */
export function slitHero(scene: Pick<Scene, "card">): number {
  const { films } = scene.card;
  const best = films.map((_, index) => index).sort((a, b) => (films[b].rating ?? 0) - (films[a].rating ?? 0) || films[b].views - films[a].views || a - b);
  return best.find((film) => films[film].poster && films[film].rating === films[best[0]].rating) ?? best[0];
}

/** The one poster the slit-scan needs, at the size it is shown. */
export function slitPosters(scene: Outline): { film: number; width: number }[] {
  return [{ film: slitHero(scene), width: posterWidth(posterBox(scene).w * scene.dpr) }];
}

function posterBox(scene: Pick<Scene, "H" | "scale">): { w: number; h: number } {
  const h = clamp(scene.H * 0.44, 200, 560 * scene.scale);
  return { w: (h * 2) / 3, h };
}

export type SlitCanvases = { gl: HTMLCanvasElement; back: HTMLCanvasElement };

/**
 * Sets the slit-scan up: compiles its program, makes its artwork, and tries a few frames to see how fast this
 * graphics card draws them. Null when it cannot run well here, and the contact sheet should play instead.
 * `onGiveUp` is called if it stops keeping up while it plays, or loses the graphics card.
 */
export function makeSlit(scene: Scene, canvases: SlitCanvases, onGiveUp: () => void): Reveal | null {
  const { W, H, card, palette, layout } = scene;
  const { films } = card;
  const glCanvas = canvases.gl;
  const gl = glCanvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  const backOrNone = canvases.back.getContext("2d");
  if (!gl || !backOrNone) return null;
  const back = backOrNone;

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
  const upload = (canvas: HTMLCanvasElement, repeat = true, height = canvas.height): Texture => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return { texture, w: canvas.width, h: height };
  };

  // ---- The artwork ----
  const hero = slitHero(scene);
  const poster = posterBox(scene);
  // One film: its poster, then the same poster turned over.
  const [art, artCtx] = sheetOf(POSTER_W, POSTER_H * 2);
  let posterTex: Texture, posterFar: Texture;
  let uneven = 0;
  try {
    drawPoster(artCtx, { ...scene, scale: 1 }, hero, 0, 0, POSTER_W, POSTER_H, { title: true });
    artCtx.save();
    artCtx.translate(0, POSTER_H * 2);
    artCtx.scale(1, -1);
    drawPoster(artCtx, { ...scene, scale: 1 }, hero, 0, 0, POSTER_W, POSTER_H);
    artCtx.restore();
    posterTex = upload(smear(art, 3), true, art.height);
    posterFar = upload(smear(art, 48), true, art.height);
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
  } catch {
    // A poster the graphics card may not read. The contact sheet draws posters without it.
    return null;
  }

  // Every film: a lane as wide as its line. A lane is a few filaments, as a poster is not one flat colour from side
  // to side. Each runs in streaks with dark between, longer and closer together the higher the rating.
  const [lanes, lanesCtx] = sheetOf(LANES_W, LANES_H);
  const random = seeded(11);
  const tones = films.map((film) => {
    const [hue, saturation] = toHsl(fromHex(film.colour));
    const plain = film.colour === SILVER || film.colour === GREY;
    const k = film.rating === null ? 0.12 : Math.pow(film.rating / RATING_MAX, 1.7);
    return { hue: plain ? 40 : hue, s: plain ? 5 : saturation * 75 * (0.5 + 0.6 * k), l: film.rating === RATING_MAX ? 58 : 9 + 43 * k, k };
  });
  films.forEach((_, index) => {
    const { hue, s, l, k } = tones[index];
    const x = scene.lines[index].u * LANES_W;
    const w = Math.max(0.5, (layout.boxes[index].w / layout.frame.w) * LANES_W);
    const filaments = w < 6 ? 1 : w < 14 ? 2 : w < 26 ? 3 : 4;
    const each = (w - 1.2) / filaments;
    const drawn = Math.max(each - (filaments > 1 ? 0.8 : 0), 0.4);
    lanesCtx.fillStyle = `hsl(${hue} ${s}% ${l * 0.13}%)`;
    lanesCtx.fillRect(x, 0, w, LANES_H);
    for (let q = 0; q < filaments; q++) {
      const fx = x + 0.6 + q * each;
      const tint = 0.82 + random() * 0.36;
      const parts = 2 + Math.floor(random() * 2);
      let y = random() * LANES_H;
      for (let part = 0; part < parts; part++) {
        const length = (60 + random() * 170) * (0.65 + 0.7 * k);
        lanesCtx.fillStyle = `hsl(${hue} ${Math.min(88, s * 1.08 + 4)}% ${Math.min(78, l * tint)}%)`;
        for (const top of [y % LANES_H, (y % LANES_H) - LANES_H]) lanesCtx.fillRect(fx, top, drawn, length);
        if (random() < 0.5) {
          lanesCtx.fillStyle = `hsl(${hue} ${s}% ${l * 0.5 * tint}%)`;
          for (const top of [(y + length) % LANES_H, ((y + length) % LANES_H) - LANES_H]) lanesCtx.fillRect(fx, top, drawn, 40 + random() * 80);
        }
        y += length + (LANES_H / parts - length) * (0.7 + random() * 0.6);
      }
    }
  });
  // The light the higher rated throw on the lanes beside them, in their own colour. In a log too long for its
  // lanes to be told apart, only the lines that stand bright on the strip throw any.
  const thrown = layout.large ? layout.bright.map((one) => one.film) : films.map((_, index) => index);
  lanesCtx.save();
  lanesCtx.globalCompositeOperation = "lighter";
  for (const index of thrown) {
    const g = glowOf(films[index].rating);
    if (g === 0) continue;
    const colour = glowColour(films[index].colour);
    lanesCtx.shadowColor = colour;
    lanesCtx.fillStyle = colour;
    lanesCtx.shadowBlur = 6 + 26 * g;
    lanesCtx.globalAlpha = (0.02 + 0.3 * g * g) * 0.6;
    lanesCtx.fillRect(scene.lines[index].u * LANES_W, -40, Math.max(0.5, (layout.boxes[index].w / layout.frame.w) * LANES_W), LANES_H + 80);
  }
  lanesCtx.restore();
  const lanesTex = upload(smear(lanes, 10), true, lanes.height);
  const lanesFar = upload(smear(lanes, 200), true, lanes.height);

  // The strip as the card draws it, so the planes can fold into exactly that.
  const unit = scene.print.width / 100;
  const [strip, stripCtx] = sheetOf(Math.round(layout.frame.w * unit), Math.round(layout.frame.h * unit));
  stripCtx.drawImage(scene.print, layout.frame.x * unit, layout.frame.y * unit, layout.frame.w * unit, layout.frame.h * unit, 0, 0, strip.width, strip.height);
  const printTex = upload(strip, false);

  // ---- The run ----
  const heroLane = Math.max((layout.boxes[hero].w / layout.frame.w) * LANES_W, LANES_W / 300);
  const heroX = (scene.lines[hero].u + layout.boxes[hero].w / layout.frame.w / 2) * LANES_W;
  // How fast the artwork runs past the slit: still, then gathering, then braking to a stop as the planes fold.
  const speed = (t: number) =>
    t < 1.7 ? 0 : t < 3.4 ? 420 * smooth(seg(t, 1.7, 3.0)) : t < 7.4 ? lerp(420, 2300, Math.pow(seg(t, 3.4, 7.4), 1.6)) : t < 8.6 ? 2300 : 2300 * Math.pow(1 - seg(t, 8.6, 10.5), 2.2);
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

  // ---- Drawing ----
  let share = Math.min(1, WIDEST / (W * scene.dpr));
  const smallest = Math.min(share, REVEAL_SLIT_SMALLEST_SHARE);
  const size = () => {
    glCanvas.width = Math.max(1, Math.round(W * scene.dpr * share));
    glCanvas.height = Math.max(1, Math.round(H * scene.dpr * share));
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  };
  size();
  const bind = (slot: number, name: "uTex" | "uFar" | "uPrint", texture: Texture) => {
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
      bind(2, "uPrint", printTex);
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
      gl.uniform1f(at.uFlat, plane.flat ?? 0);
      gl.uniform1f(at.uFog, plane.fog ?? 1);
      gl.uniform1f(at.uVMax, plane.vMax ?? 1);
      gl.uniform1f(at.uSoft, plane.soft);
      gl.uniform1f(at.uSoftFar, plane.softFar);
      gl.uniform2f(at.uWipe, plane.wipe?.[0] ?? 0, plane.wipe?.[1] ?? -1);
      gl.uniform1f(at.uToPrint, plane.toPrint ?? 0);
      gl.uniform1f(at.uPH, plane.printHalf ?? 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };

  // A few frames of the fullest moment, to warm the program up and to see how long one takes here. The picture is
  // made smaller until a frame is quick, and if it is slow even at the smallest size this is not the screen for it.
  const fullest: Plane = { tex: lanesTex, far: lanesFar, cx: cx0, cy: cy0, g0: slit, yN: H / 2 + 2, s0: seam / LANES_W, sN: (seam / LANES_W) * 15, travel: 5000, alpha: 1, soft: 24, softFar: 2 };
  const pixel = new Uint8Array(4);
  const trial = () => {
    planes([fullest, { ...fullest, tex: posterTex, far: posterFar, alpha: 0.5 }]);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  trial();
  for (;;) {
    const started = performance.now();
    for (let k = 0; k < 4; k++) trial();
    const each = (performance.now() - started) / 4;
    if (each <= REVEAL_SLIT_TRIAL_MAX_MS) break;
    if (share <= smallest) {
      dispose();
      return null;
    }
    share = Math.max(smallest, share * 0.7);
    size();
  }
  gl.clear(gl.COLOR_BUFFER_BIT);

  let pace: Pace = { slow: 0, share, stuck: 0 };
  let last = 0;
  let over = false;
  const lost = () => {
    over = true;
    onGiveUp();
  };
  glCanvas.addEventListener("webglcontextlost", lost);

  function dispose() {
    glCanvas.removeEventListener("webglcontextlost", lost);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }

  function render(ctx: CanvasRenderingContext2D, t: number) {
    const F = scene.F;
    back.clearRect(0, 0, W, H);
    const swapped = seg(t, AT.swap[0], AT.swap[1]);
    if (over || swapped >= 1) {
      gl!.clearColor(0, 0, 0, 0);
      gl!.clear(gl!.COLOR_BUFFER_BIT);
      return drawPrintAt(ctx, scene, F);
    }
    // A slow machine gets a smaller picture, enlarged, before it gets a slower one.
    const now = performance.now();
    if (last > 0 && t > AT.grow[0] && t < AT.fold[1]) {
      const next = paceAfter(pace, now - last);
      if (next.giveUp) return lost();
      if (next.share !== pace.share) {
        share = next.share;
        size();
      }
      pace = next;
    }
    last = now;

    const travel = travelAt(t);
    // Eased gently at both ends: a quicker fold in the middle would take the screen from bright to dark too fast.
    const fold = smooth(seg(t, AT.fold[0], AT.fold[1]));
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

    // ---- The planes ----
    const open = inOut(seg(t, AT.open[0], AT.open[1]));
    const sCruise = seam / LANES_W;
    const sHero = PW / heroLane;
    const deep = lerp(7, 15, inOut(seg(t, 3.0, 6.4))) * (1 + 0.2 * smooth(seg(t, 6.0, 8.0)));
    const sFlat = F.w / LANES_W;
    const s0c = Math.exp(lerp(Math.log(sHero), Math.log(sCruise), open));
    const s0 = Math.exp(lerp(Math.log(s0c), Math.log(sFlat), fold));
    const sN = Math.exp(lerp(Math.log(s0c * deep), Math.log(sFlat), fold));
    const cy = lerp(cy0, F.y + F.h / 2, fold);
    const cx = lerp(cx0, F.x + F.w / 2, fold);
    const yN = lerp(Math.max(cy0, H - cy0) + 2, F.h / 2, fold);
    const g0 = lerp(slit, 0, fold);
    // The one film's lane starts in the middle of the screen and glides to its place among the rest. The glide is
    // even on the screen, whatever the view's scale is doing, so the poster over it never runs off and back.
    const aside = lerp(0, (heroX - LANES_W / 2) * sCruise, open);
    const shift = heroX - LANES_W / 2 - aside / s0c;
    const list: Plane[] = [];
    // Every film. It spreads outward from the one film's own lane as the view opens, so nothing is laid over
    // anything else: the one poster's streaks narrow to their lane while its neighbours arrive on both sides.
    // They come up over most of a second: a film rated five has a bright lane, and it must not arrive all at once.
    const all = smooth(seg(t, AT.open[0] - 0.1, AT.open[0] + 0.7));
    const toPrint = smooth(seg(fold, 0.5, 0.97));
    if (all > 0) {
      // How far the other films reach from the one film's lane, measured on the screen and growing at one steady
      // rate, so the screen fills with their light evenly and never in a rush. By the end it is past every edge.
      const spread = lerp(PW * 0.5, W * 0.85, seg(t, AT.open[0], AT.open[1] - 0.3)) / s0c;
      list.push({
        tex: lanesTex,
        far: lanesFar,
        cx,
        cy,
        g0,
        yN,
        s0,
        sN,
        travel,
        alpha: all,
        shift,
        flat: seg(fold, 0.4, 0.9) * 1.2,
        fog: 1 - smooth(seg(fold, 0, 0.5)),
        soft: lerp(22 * scene.scale, 0.75, smooth(seg(fold, 0.2, 1))),
        softFar: lerp(3, 0.75, fold),
        wipe: [heroX, t < AT.open[1] ? spread : -1],
        toPrint,
        printHalf: F.h / 2,
      });
    }
    // The one film. Its planes stand exactly over its own lane among the rest, and give way once that lane is narrow.
    const one = seg(t, AT.grow[0], AT.grow[0] + 0.35) * (1 - smooth(seg(open, 0.72, 1)));
    if (one > 0) {
      const scale = (PW / POSTER_W) * (s0c / sHero);
      const grown = smooth(seg(t, AT.grow[0], AT.grow[1]));
      // Where the one film's lane is on the screen now. As the view opens the lane moves to its place among the rest, and the poster goes with it.
      const over = cx0 + aside;
      list.push({ tex: posterTex, far: posterFar, cx: over, cy: cy0, g0: slit, yN: Math.max(cy0, H - cy0) + 2, s0: scale, sN: scale * deep, travel: travel + POSTER_H / 2, alpha: one * 0.95 * Math.min(1, REVEAL_SLIT_POSTER_UNEVEN_MAX / Math.max(uneven, 0.01)), vMax: grown, soft: lerp(PW * 0.05, 1.5, open), softFar: lerp(H * 0.16, 3, grown) });
    }
    planes(list);

    // The seam: the slit itself, a thin line of light the planes run out of.
    const lit = seg(t, AT.grow[0], AT.grow[0] + 0.65) * (1 - seg(fold, 0.2, 0.7));
    if (lit > 0) {
      const half = lerp(PW / 2, Math.min(W, LANES_W * s0) / 2, smooth(seg(t, AT.open[0], AT.open[1]))) + 30 * scene.scale;
      const line = ctx.createLinearGradient(cx - half, 0, cx + half, 0);
      line.addColorStop(0, faded(palette.burn, 0));
      line.addColorStop(0.2, faded(palette.burn, 0.5));
      line.addColorStop(0.8, faded(palette.burn, 0.5));
      line.addColorStop(1, faded(palette.burn, 0));
      ctx.globalAlpha = lit * 0.55;
      ctx.fillStyle = line;
      ctx.fillRect(cx - half, cy - 1, half * 2, 2);
      ctx.globalAlpha = 1;
    }

    // The decades, named along the seam where each one's first lane leaves the slit. They stand still and read.
    const naming = 1 - seg(t, 7.7, 8.15);
    if (t > AT.open[1] - 0.2 && naming > 0) {
      const px = 15 * scene.scale;
      let lastRight = -Infinity;
      scene.decades.forEach((decade, place) => {
        const alpha = outCubic(seg(t, AT.open[1] + place * 0.09, AT.open[1] + 0.45 + place * 0.09)) * naming;
        if (alpha <= 0) return;
        const x = cx + (scene.lines[decade.films[0]].u * LANES_W - LANES_W / 2 - shift) * s0;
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

    // The planes are flat on the strip and are its picture. The card's own strip takes their place.
    drawPrintAt(ctx, scene, F, swapped);
  }

  return { seconds: REVEAL_SLIT_SECONDS, render, dispose };
}

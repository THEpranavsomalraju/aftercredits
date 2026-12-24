"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from "react";
import { Poster } from "@/components/poster";
import { nearestOffset, restAfterFlick, springStep, wrapIndex } from "@/lib/home/carousel-motion";
import { pageScale } from "@/lib/page-scale";

/** One poster on the stage. */
export type LensSlide = {
  id: string;
  title: string;
  /** The film's color. The poster is this color with the title on it until its image loads, or if it has none. */
  color: string;
  /** The poster image address. It must allow cross-origin use, as TMDB's image server does. */
  image?: string;
};

/** What the page around the stage can ask of it. */
export type LensStageHandle = {
  /** Moves by whole posters: 1 is the next one, -1 the previous one. */
  step: (by: number) => void;
};

type LensStageProps = {
  slides: LensSlide[];
  /** Called with the index of the poster in the middle, each time it changes. */
  onChange: (index: number) => void;
  /** Called when the person clicks or taps the poster in the middle. */
  onOpen: (index: number) => void;
  ref?: Ref<LensStageHandle>;
};

// The look of the lens.
const BEND = 0.4; // how much taller a poster is at the edge of the stage: 0.4 is 40% taller
const GAP = 0.14; // space between posters, as a share of a poster's width
const CORNER = 5; // corner rounding in pixels, the same as --radius-poster
const RISE_SECONDS = 1.1; // how long the posters take to rise into place when the page opens
const TAP_SLOP = 6; // a press that moves less than this many pixels is a click, not a drag

/** Poster width for a stage this wide. Half the screen on a phone, about a sixth of it on a desktop. */
function posterWidth(stageWidth: number): number {
  if (stageWidth < 640) return Math.round(stageWidth * 0.5);
  return Math.round(Math.max(170, Math.min(220, stageWidth * 0.17)));
}

// Places one poster. The further its points are from the middle of the stage,
// the more they are stretched up and down, which is what bends the outer posters.
const VERTEX_SHADER = `
attribute vec2 aCorner;   // a point on the poster, 0 to 1 each way
uniform vec2 uStage;      // stage size in pixels
uniform vec2 uCard;       // poster size in pixels
uniform float uX;         // poster center, in pixels from the middle of the stage
uniform float uBend;
uniform float uSpeed;     // how fast the row is moving, -1 to 1
uniform float uRise;      // 0 while still below its place, 1 once in place
varying vec2 vCorner;
varying float vAcross;    // -1 at the left edge of the stage, 1 at the right

void main() {
  vec2 point = vec2(uX + (aCorner.x - 0.5) * uCard.x, (aCorner.y - 0.5) * uCard.y);
  point.y -= (1.0 - uRise) * uCard.y * 0.9;
  vec2 place = point / (uStage * 0.5);
  float across = clamp(place.x, -1.4, 1.4);
  // The middle of the stage, one poster wide, is left flat. The curve starts past it
  // and still reaches its full strength at the edge of the stage.
  float flatPart = uCard.x / uStage.x;
  float past = max(abs(across) - flatPart, 0.0) / (1.0 - flatPart);
  float curve = past * past;
  place.y *= 1.0 + uBend * curve;
  place.y += uSpeed * 0.05 * sin(aCorner.x * 3.14159) * (aCorner.y - 0.5);
  place.x *= 1.0 - 0.06 * uBend * curve;
  vCorner = aCorner;
  vAcross = across;
  gl_Position = vec4(place, 0.0, 1.0);
}`;

// Colors one poster: the picture, a slight split of red and blue that grows
// toward the edge of the stage, darker sides, rounded corners, and a faint light edge.
const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uCard;
uniform float uPictureShape;  // picture width divided by height
uniform float uSpeed;
uniform float uRise;
uniform float uShift;         // slides the picture sideways inside its frame
uniform float uCorner;
varying vec2 vCorner;
varying float vAcross;

// Distance to the edge of a rounded box. Negative inside.
float roundedBox(vec2 point, vec2 halfSize, float radius) {
  vec2 d = abs(point) - halfSize + radius;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - radius;
}

void main() {
  // Fill the frame with the picture, cropping whichever way it overflows.
  float cardShape = uCard.x / uCard.y;
  vec2 uv = vCorner - 0.5;
  if (uPictureShape > cardShape) uv.x *= cardShape / uPictureShape;
  else uv.y *= uPictureShape / cardShape;
  uv = uv / 1.06 + 0.5;
  uv.x += uShift;

  float split = (0.0012 + 0.0045 * vAcross * vAcross) * (1.0 + abs(uSpeed) * 1.2);
  vec3 color = vec3(
    texture2D(uPicture, uv + vec2(split, 0.0)).r,
    texture2D(uPicture, uv).g,
    texture2D(uPicture, uv - vec2(split, 0.0)).b
  );
  color *= 1.0 - 0.42 * min(1.0, vAcross * vAcross);

  float edge = roundedBox((vCorner - 0.5) * uCard, uCard * 0.5, uCorner);
  color += smoothstep(-2.0, 0.0, edge) * 0.10;
  float alpha = smoothstep(0.75, -0.75, edge) * uRise;
  gl_FragColor = vec4(color * alpha, alpha);
}`;

/** A flat sheet of triangles, so a poster can bend. Points run 0 to 1 each way. */
function sheet(columns: number, rows: number): Float32Array {
  const points: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const left = column / columns;
      const right = (column + 1) / columns;
      const bottom = row / rows;
      const top = (row + 1) / rows;
      points.push(left, bottom, right, bottom, left, top, left, top, right, bottom, right, top);
    }
  }
  return new Float32Array(points);
}

/** Draws the stand-in poster: the film's color, deepened toward the page, with the title at the bottom. */
function paintPoster(slide: LensSlide): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 600;
  const pen = canvas.getContext("2d");
  if (!pen) return canvas;

  const tokens = getComputedStyle(document.documentElement);
  pen.fillStyle = tokens.getPropertyValue("--bg").trim();
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.globalAlpha = 0.46;
  pen.fillStyle = slide.color;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.globalAlpha = 1;

  // The title, wrapped to the poster's width and stacked up from the bottom.
  const margin = 40;
  const lineHeight = 40;
  pen.fillStyle = tokens.getPropertyValue("--ink").trim();
  pen.font = `600 33px ${getComputedStyle(document.body).fontFamily}`;
  const lines: string[] = [];
  for (const word of slide.title.split(" ")) {
    const longer = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && pen.measureText(longer).width <= canvas.width - margin * 2) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  lines.forEach((line, index) => {
    pen.fillText(line, margin, canvas.height - margin - (lines.length - 1 - index) * lineHeight);
  });
  return canvas;
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/**
 * A looping row of posters seen through a curved lens, drawn on one canvas.
 * The middle poster is flat. The further out a poster is, the taller and more bent it gets.
 *
 * Drag or flick it, swipe sideways on a trackpad, or click a side poster to bring it to the middle.
 * It never moves on its own. With reduced motion it jumps between posters instead of gliding.
 * Without WebGL it shows the middle poster as an ordinary picture.
 */
export function LensStage({ slides, onChange, onOpen, ref }: LensStageProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stepBy = useRef<(by: number) => void>(() => {});
  const [plain, setPlain] = useState<{ index: number } | null>(null);

  const reportChange = useEffectEvent(onChange);
  const reportOpen = useEffectEvent(onOpen);

  useImperativeHandle(ref, () => ({ step: (by) => stepBy.current(by) }), []);

  useEffect(() => {
    const stage = root.current;
    const surface = canvas.current;
    const count = slides.length;
    if (!stage || !surface || count === 0) return;

    const gl = surface.getContext("webgl", { premultipliedAlpha: true, antialias: true, alpha: true });
    const program = gl?.createProgram();
    const vertex = gl && compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragment = gl && compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (gl && program && vertex && fragment) {
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
    }
    if (!gl || !program || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
      // No WebGL here. Show ordinary posters, moved by the buttons and arrow keys.
      let index = 0;
      const show = () => {
        setPlain({ index });
        reportChange(index);
      };
      const first = requestAnimationFrame(show);
      stepBy.current = (by) => {
        index = wrapIndex(index + by, count);
        show();
      };
      return () => cancelAnimationFrame(first);
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    gl.useProgram(program);
    const mesh = sheet(36, 12);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "aCorner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const at = {
      stage: uniform("uStage"),
      card: uniform("uCard"),
      x: uniform("uX"),
      bend: uniform("uBend"),
      speed: uniform("uSpeed"),
      rise: uniform("uRise"),
      pictureShape: uniform("uPictureShape"),
      shift: uniform("uShift"),
      corner: uniform("uCorner"),
    };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    let gone = false; // true once this effect has been cleaned up

    // Sizes, measured when the stage changes width. The frame loop only reads them.
    let width = 0;
    let height = 1;
    let cardWidth = 1;
    let cardHeight = 1;
    let stride = 1; // pixels from one poster's center to the next
    let scale = 1; // how much a big screen enlarges the page, see lib/page-scale.ts

    // Where the row is. All three are counted in posters.
    let position = 0;
    let speed = 0;
    let target = 0;
    let current = 0; // the poster last reported as being in the middle

    let rise = reducedMotion.matches ? 1 : 0;
    let riseStarted = -1;
    let frame = 0;
    let lastTime = 0;
    let onScreen = true;

    // The press in progress, if any. A press that barely moves counts as a click.
    let dragging = false;
    let pressX = 0;
    let pressPosition = 0;
    let lastX = 0;
    let lastMoved = 0;
    let flick = 0;
    let travelled = 0;

    const draw = () => {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(at.stage, width, height);
      gl.uniform2f(at.card, cardWidth, cardHeight);
      gl.uniform1f(at.bend, BEND);
      gl.uniform1f(at.corner, CORNER);
      gl.uniform1f(at.speed, reducedMotion.matches ? 0 : Math.max(-1, Math.min(1, speed * 0.12)));
      for (let index = 0; index < count; index++) {
        const offset = nearestOffset(index, position, count);
        const x = offset * stride;
        if (Math.abs(x) > width / 2 + stride * 1.5) continue;
        // Posters rise one after another, the middle one first.
        const turn = Math.max(0, Math.min(1, (rise - Math.abs(offset) * 0.12) / 0.6));
        gl.bindTexture(gl.TEXTURE_2D, pictures[index].texture);
        gl.uniform1f(at.x, x);
        gl.uniform1f(at.rise, 1 - Math.pow(1 - turn, 3));
        gl.uniform1f(at.pictureShape, pictures[index].shape);
        gl.uniform1f(at.shift, Math.max(-0.025, Math.min(0.025, -offset * 0.018)));
        gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 2);
      }
    };

    const tick = (now: number) => {
      frame = 0;
      const seconds = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
      lastTime = now;

      let rising = rise < 1;
      if (rising) {
        if (riseStarted < 0) riseStarted = now;
        // Runs past 1 so the outermost posters, which start last, finish too.
        rise = (now - riseStarted) / (RISE_SECONDS * 1000);
        if (rise >= 1.5) {
          rise = 1;
          rising = false;
        }
      }

      if (!dragging) {
        if (reducedMotion.matches) {
          position = target;
          speed = 0;
        } else {
          [position, speed] = springStep(position, speed, target, seconds);
        }
      }

      const middle = wrapIndex(Math.round(position), count);
      if (middle !== current) {
        current = middle;
        reportChange(middle);
      }

      const settled = !dragging && !rising && Math.abs(target - position) < 0.0005 && Math.abs(speed) < 0.001;
      if (settled) position = target;
      draw();
      if (settled) lastTime = 0;
      else if (onScreen) frame = requestAnimationFrame(tick);
    };

    function wake() {
      if (!frame && onScreen && !gone) frame = requestAnimationFrame(tick);
    }

    // One picture per poster: the painted stand-in first, then the real image once it loads.
    const pictures = slides.map((slide) => {
      const texture = gl.createTexture();
      const picture = { texture, shape: 2 / 3 };
      const upload = (source: HTMLCanvasElement | HTMLImageElement, shape: number) => {
        if (gone) return;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        picture.shape = shape;
        wake();
      };
      upload(paintPoster(slide), 2 / 3);
      if (slide.image) {
        const image = new Image();
        image.crossOrigin = "anonymous";
        image.decoding = "async";
        image.onload = () => upload(image, image.naturalWidth / image.naturalHeight);
        image.src = slide.image;
      } else {
        // The title was drawn before the page's font arrived. Draw it again once it has.
        void document.fonts.ready.then(() => upload(paintPoster(slide), 2 / 3));
      }
      return picture;
    });

    // THE ONE WAY THE ROW IS SENT TO A POSTER (#277). The arrow buttons and the arrow keys (through `step`) and
    // a click on a neighbouring poster all come here, so all three move alike: the spring in `tick` carries the
    // row there, or with reduced motion it is there on the next frame.
    const settleOn = (poster: number) => {
      target = poster;
      wake();
    };

    stepBy.current = (by) => settleOn(Math.round(target) + by);

    // Where the pointer is across the window, in the same pixels as the sizes above.
    const pointerX = (event: PointerEvent) => event.clientX / scale;

    // Dragging, and clicking on whichever poster is under the pointer.
    const onPress = (event: PointerEvent) => {
      if (event.button !== 0) return;
      dragging = true;
      pressX = lastX = pointerX(event);
      lastMoved = event.timeStamp;
      pressPosition = position;
      flick = 0;
      travelled = 0;
      surface.setPointerCapture(event.pointerId);
      wake();
    };
    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const seconds = Math.max(1, event.timeStamp - lastMoved) / 1000;
      const x = pointerX(event);
      flick = flick * 0.6 + (-(x - lastX) / stride / seconds) * 0.4;
      travelled = Math.max(travelled, Math.abs(x - pressX));
      lastX = x;
      lastMoved = event.timeStamp;
      position = pressPosition - (x - pressX) / stride;
      speed = flick;
      wake();
    };
    const onRelease = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      if (event.type === "pointerup" && travelled < TAP_SLOP) {
        speed = 0;
        const fromMiddle = pointerX(event) - surface.getBoundingClientRect().left / scale - width / 2;
        const pressed = Math.round(position + fromMiddle / stride);
        const onAPoster = Math.abs(fromMiddle - (pressed - position) * stride) < cardWidth / 2;
        if (onAPoster && pressed === Math.round(position)) reportOpen(wrapIndex(pressed, count));
        else settleOn(onAPoster ? pressed : Math.round(position));
      } else {
        target = restAfterFlick(position, flick);
        speed = flick;
      }
      wake();
    };

    // A sideways swipe on a trackpad moves the row, then it settles on the nearest poster.
    let wheelRest = 0;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      position += event.deltaX / scale / stride;
      target = position;
      speed = 0;
      window.clearTimeout(wheelRest);
      wheelRest = window.setTimeout(() => {
        target = Math.round(position);
        wake();
      }, 120);
      wake();
    };

    surface.addEventListener("pointerdown", onPress);
    surface.addEventListener("pointermove", onMove);
    surface.addEventListener("pointerup", onRelease);
    surface.addEventListener("pointercancel", onRelease);
    surface.addEventListener("wheel", onWheel, { passive: false });
    reducedMotion.addEventListener("change", wake);

    // The stage's height follows its width, so the tallest poster at the edge still fits.
    // On a big screen the window can change size while the stage's own width stays the
    // same and only the page's scale changes, so this also runs when the window resizes.
    const measure = () => {
      const newWidth = Math.round(stage.clientWidth);
      const newScale = pageScale();
      if ((newWidth === width && newScale === scale) || newWidth === 0) return;
      width = newWidth;
      scale = newScale;
      cardWidth = posterWidth(width);
      cardHeight = Math.round(cardWidth * 1.5);
      stride = cardWidth * (1 + GAP);
      height = Math.round(cardHeight * (1 + BEND));
      stage.style.height = `${height}px`;
      // The canvas is enlarged with the page, so it needs that many more pixels to stay sharp.
      const sharpness = Math.min(2, window.devicePixelRatio || 1) * scale;
      surface.width = Math.round(width * sharpness);
      surface.height = Math.round(height * sharpness);
      gl.viewport(0, 0, surface.width, surface.height);
      wake();
    };
    const resizing = new ResizeObserver(measure);
    resizing.observe(stage);
    window.addEventListener("resize", measure);

    // Stop drawing while the carousel is scrolled out of view.
    const watching = new IntersectionObserver((entries) => {
      onScreen = entries[0].isIntersecting;
      if (onScreen) wake();
    });
    watching.observe(stage);

    return () => {
      gone = true;
      stepBy.current = () => {};
      cancelAnimationFrame(frame);
      window.clearTimeout(wheelRest);
      resizing.disconnect();
      window.removeEventListener("resize", measure);
      watching.disconnect();
      surface.removeEventListener("pointerdown", onPress);
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerup", onRelease);
      surface.removeEventListener("pointercancel", onRelease);
      surface.removeEventListener("wheel", onWheel);
      reducedMotion.removeEventListener("change", wake);
      for (const picture of pictures) gl.deleteTexture(picture.texture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    };
  }, [slides]);

  const plainSlide = plain ? slides[plain.index] : undefined;

  return (
    // The starting height is close to the real one, which is set as soon as the stage is measured.
    <div ref={root} className="relative h-[462px] w-full overflow-hidden select-none max-sm:h-[380px]">
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={`absolute inset-0 block size-full cursor-grab touch-pan-y active:cursor-grabbing ${plain ? "hidden" : ""}`}
      />
      {plain && plainSlide && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => onOpen(plain.index)}
          className="absolute top-1/2 left-1/2 w-[min(50vw,220px)] -translate-1/2 cursor-pointer"
        >
          <Poster title={plainSlide.title} color={plainSlide.color} src={plainSlide.image} decorative />
        </button>
      )}
    </div>
  );
}

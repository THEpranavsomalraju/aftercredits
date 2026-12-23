"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { CountUp } from "@/components/count-up";
import { Poster } from "@/components/poster";
import { APP_NAME, TASTE_HOLD_MS, TASTE_SLIDE_MS, TASTE_STORY_MIN_FILMS } from "@/lib/config";
import { formatCount } from "@/lib/format";
import type { LogSurroundings } from "@/lib/logs/source";
import { useLogsAround } from "@/lib/logs/use-logs-around";
import { myTasteStory } from "@/lib/taste/mine";
import type { SlideName, StoryFilm, TasteStory } from "@/lib/taste/story";

/**
 * "Play my taste" for the signed-in person, built from their own logs. The logs live in the
 * browser, so nothing is drawn until they have been read.
 */
export function PlayMyOwnTaste({ around }: { around: LogSurroundings }) {
  const { logs, ready, catalogue } = useLogsAround(around);
  const story = useMemo(() => myTasteStory(logs, catalogue), [logs, catalogue]);
  // As tall as the button, so the page does not jump when the logs arrive.
  if (!ready) return <div className="mt-4 h-11" />;
  return <PlayMyTaste story={story} />;
}

/**
 * "Play my taste" on the profile. Before the person has finished enough films
 * there is no story, and a short line says when it will appear.
 */
export function PlayMyTaste({ story }: { story: TasteStory | null }) {
  const [playing, setPlaying] = useState(false);

  if (!story) {
    return (
      <p className="mt-4 max-w-[46ch] text-sm text-soft">
        Your taste story appears after your first {TASTE_STORY_MIN_FILMS} films.
      </p>
    );
  }

  return (
    <div className="mt-4">
      <Button onClick={() => setPlaying(true)}>Play my taste</Button>
      {playing && <TasteStoryPlayer story={story} onClose={() => setPlaying(false)} />}
    </div>
  );
}

/**
 * The taste story, full screen, one slide at a time.
 *
 * Tap the right two thirds for the next slide and the left third to go back, or use the arrow keys.
 * Holding a press, or the Space key, pauses. Escape or Close ends it. The last slide stays.
 *
 * It is the browser's own <dialog>, which keeps keyboard focus inside while
 * open and hands it back to the "Play my taste" button when closed.
 */
function TasteStoryPlayer({ story, onClose }: { story: TasteStory; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  // Paused with the Space key or the Pause button. It stays until they press again or change slide.
  const [paused, setPaused] = useState(false);
  // Paused by a press that is still held down.
  const [held, setHeld] = useState(false);
  // When the press that is held down began. Null when the last press came from the keyboard.
  const pressedAt = useRef<number | null>(null);

  const slide = story.slides[index];
  const lastIndex = story.slides.length - 1;
  // Each slide takes its color from the poster it is about.
  const tint = slideFilm(story, slide).accent;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function move(by: number) {
    setIndex(Math.max(0, Math.min(lastIndex, index + by)));
    setPaused(false);
  }

  /** A tap changes the slide. Letting go after a long hold does not: that was a pause. */
  function tap(by: number) {
    const heldFor = pressedAt.current === null ? 0 : performance.now() - pressedAt.current;
    pressedAt.current = null;
    if (heldFor < TASTE_HOLD_MS) move(by);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowRight") move(1);
    if (event.key === "ArrowLeft") move(-1);
    if (event.key === " ") {
      // Space always means pause here, even with a button in focus. Enter still presses the button.
      event.preventDefault();
      if (!event.repeat) setPaused(!paused);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-label="Your taste story"
      className="m-0 size-full max-h-none max-w-none overflow-hidden bg-bg p-0 text-ink"
      onKeyDown={onKeyDown}
      // A button is pressed when Space is let go, so that is stopped here too.
      onKeyUp={(event) => event.key === " " && event.preventDefault()}
      onPointerDown={() => {
        pressedAt.current = performance.now();
        setHeld(true);
      }}
      onPointerUp={() => setHeld(false)}
      onPointerCancel={() => setHeld(false)}
    >
      <div
        className={`relative mx-auto flex h-full max-w-[520px] flex-col overflow-hidden px-[clamp(22px,6vw,38px)] pt-[26px] pb-6 select-none [-webkit-touch-callout:none] ${
          paused || held ? "story-paused" : ""
        }`}
        style={
          {
            "--accent": tint,
            "--slide-time": `${TASTE_SLIDE_MS}ms`,
            background: "color-mix(in oklch, var(--accent) 34%, var(--bg))",
          } as CSSProperties
        }
      >
        {/* One bar per slide. Screen readers get "Slide 2 of 4" with the slide instead. */}
        <div aria-hidden="true" className="relative z-10 flex gap-[5px]">
          {story.slides.map((name, position) => (
            <span key={name} className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/25">
              {position < index || (position === index && index === lastIndex) ? (
                <span className="block h-full bg-ink" />
              ) : position === index ? (
                <span className="story-fill block h-full bg-ink" onAnimationEnd={() => move(1)} />
              ) : null}
            </span>
          ))}
        </div>

        <div className="relative z-10 mt-2 flex justify-end gap-1">
          {index < lastIndex && (
            // With reduced motion nothing moves by itself, so there is nothing to pause.
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              className="min-h-11 cursor-pointer px-2 font-semibold text-ink/75 motion-reduce:hidden"
            >
              {paused ? "Play" : "Pause"}
            </button>
          )}
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="-mr-2 min-h-11 cursor-pointer px-2 font-semibold"
          >
            Close
          </button>
        </div>

        {/* The two tap areas cover the slide below the buttons: back on the left third, next on the rest. */}
        {index > 0 && (
          <button
            type="button"
            aria-label="Back"
            onClick={() => tap(-1)}
            onContextMenu={(event) => event.preventDefault()}
            className="absolute top-20 bottom-0 left-0 z-[5] w-[34%] cursor-pointer rounded-none"
          />
        )}
        {index < lastIndex && (
          <button
            type="button"
            aria-label="Next"
            onClick={() => tap(1)}
            onContextMenu={(event) => event.preventDefault()}
            className="absolute top-20 right-0 bottom-0 z-[5] w-[66%] cursor-pointer rounded-none"
          />
        )}

        {/* Read out in full each time the slide changes. */}
        <div aria-live="polite" aria-atomic="true" className="flex min-h-0 flex-1 flex-col">
          <p className="sr-only">
            Slide {index + 1} of {story.slides.length}
          </p>
          <div key={slide} className="story-in flex min-h-0 flex-1 flex-col justify-center gap-5">
            {slide === "watched" && <WatchedSlide story={story} />}
            {slide === "style" && <StyleSlide story={story} />}
            {slide === "genre" && <GenreSlide story={story} />}
            {slide === "card" && <TasteCard story={story} />}
          </div>
        </div>

        {/* The site name sits at the foot of the card, so it is in the screenshot. */}
        {slide === "card" && <p className="text-center text-sm font-semibold tracking-tight text-ink/60">{APP_NAME}</p>}
      </div>
    </dialog>
  );
}

/** The film whose poster color a slide takes. */
function slideFilm(story: TasteStory, slide: SlideName): StoryFilm {
  if (slide === "genre" && story.topGenre) return story.topGenre.films[0];
  return story.topFilms[0];
}

// The type sizes are the demo's: one large line or number per slide, and plain text around it.
const headline = "text-[clamp(34px,9vw,48px)] leading-[1.04] font-bold tracking-[-0.03em] text-balance";
const plain = "text-lg leading-[1.45]";

/** A whole number for the count-up. Outside the component so it is the same function on every render. */
function wholeNumber(value: number): string {
  return formatCount(Math.round(value));
}

function WatchedSlide({ story }: { story: TasteStory }) {
  return (
    <>
      <p className={plain}>You’ve watched</p>
      <h2 className="flex flex-col gap-5">
        <span className="text-[clamp(96px,29vw,164px)] leading-[0.86] font-bold tracking-[-0.06em] tabular-nums">
          <CountUp to={story.filmCount} format={wholeNumber} />
        </span>
        <span className={headline}>films</span>
      </h2>
      <p className={plain}>
        {story.hours > 0 && `About ${formatCount(story.hours)} ${story.hours === 1 ? "hour" : "hours"} in the dark. `}
        {story.didNotFinishCount > 0 && `Plus ${formatCount(story.didNotFinishCount)} you did not finish.`}
      </p>
    </>
  );
}

function StyleSlide({ story }: { story: TasteStory }) {
  if (!story.style) return null;
  const film = story.topFilms[0];
  return (
    <>
      <div className="w-[min(58%,calc(31vh/var(--page-scale)))]">
        <StoryPoster film={film} sizes="260px" />
      </div>
      <h2 className={headline}>{story.style.line}</h2>
      <p className={plain}>{story.style.detail}</p>
    </>
  );
}

function GenreSlide({ story }: { story: TasteStory }) {
  if (!story.topGenre) return null;
  const { genre, count, films } = story.topGenre;
  return (
    <>
      <p className={plain}>You keep coming back to</p>
      <h2 className="text-[clamp(48px,14vw,76px)] leading-[0.98] font-bold tracking-[-0.04em] text-balance">{genre}</h2>
      <div className="flex gap-3">
        {films.map((film) => (
          <div key={film.id} className="w-[30%]">
            <StoryPoster film={film} sizes="150px" />
          </div>
        ))}
      </div>
      <p className={plain}>
        {formatCount(count)} of your {formatCount(story.filmCount)} films.
      </p>
    </>
  );
}

/** The final slide, and the one people screenshot: the whole story on one card. */
function TasteCard({ story }: { story: TasteStory }) {
  const middle = (story.topFilms.length - 1) / 2;
  return (
    <>
      <p className="font-semibold text-ink/75">{story.name ? `${story.name}’s taste in film` : "My taste in film"}</p>
      <h2 className={headline}>{story.style ? story.style.line : `${formatCount(story.filmCount)} films so far`}</h2>

      {/* Their highest-rated films, fanned out like a hand of cards. */}
      <div className="flex justify-center px-[6%] py-3">
        {story.topFilms.map((film, position) => (
          <div
            key={film.id}
            className="mx-[-3%] w-[28%] flex-none"
            style={{ transform: `rotate(${(position - middle) * 6}deg) translateY(${Math.abs(position - middle) * 5}px)` }}
          >
            <StoryPoster film={film} sizes="150px" />
          </div>
        ))}
      </div>

      <dl className="grid gap-2.5">
        <CardRow label="Films watched">{formatCount(story.filmCount)}</CardRow>
        {story.hours > 0 && <CardRow label="Hours in the dark">{formatCount(story.hours)}</CardRow>}
        {story.topGenre && <CardRow label="Top genre">{story.topGenre.genre}</CardRow>}
      </dl>
    </>
  );
}

function CardRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3.5 border-t border-ink/20 pt-2.5">
      <dt className="text-ink/75">{label}</dt>
      <dd className="text-right font-bold tabular-nums">{children}</dd>
    </div>
  );
}

/** A poster on a slide, with the shadow the demo gives posters that sit on a color. */
function StoryPoster({ film, sizes }: { film: StoryFilm; sizes: string }) {
  return (
    <div className="rounded-poster shadow-[0_8px_22px_rgb(0_0_0/0.45)]">
      <Poster title={film.title} src={film.poster} color={film.accent} sizes={sizes} />
    </div>
  );
}

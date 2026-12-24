"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { PrintedCard } from "@/components/you-on-film";
import type { RevealKind } from "@/lib/reveal/choose";
import { play, preloadPosters, type Playing } from "@/lib/reveal/play";

export { preloadPosters };

type RevealProps = {
  /** The reveal asked for. The contact sheet plays in its place when the slit-scan cannot run well on this screen. */
  kind: RevealKind;
  /** The card the reveal ends on, as it stands on the screen under it. */
  printed: PrintedCard;
  /** Lets what holds the reveal end it: the Skip button and the Escape key. */
  controlsRef: RefObject<Playing | null>;
  /** Called when the reveal begins to move, and when it is over, however it ended. */
  onStart: () => void;
  onEnd: () => void;
};

/**
 * The first-time reveal before the "You on film" card (#287): the canvases it is drawn on, over the whole screen.
 * lib/reveal/play.ts does the playing. This file and everything it draws with are only fetched when "Me on film"
 * is pressed, or while the page is idle before a first press, so they are no part of the profile's first load.
 */
export default function MeOnFilmReveal({ kind, printed, controlsRef, onStart, onEnd }: RevealProps) {
  const root = useRef<HTMLDivElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const gl = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const section = printed.stage.closest<HTMLElement>("section");
    if (!root.current || !room.current || !back.current || !gl.current || !front.current || !section) {
      onEnd();
      return;
    }
    const playing = play(
      { root: root.current, room: room.current, back: back.current, gl: gl.current, front: front.current, section, ...printed },
      kind,
      onStart,
      onEnd,
    );
    controlsRef.current = playing;
    return () => {
      controlsRef.current = null;
      playing.stop();
    };
    // One reveal for each time this is shown. What it is given does not change while it plays.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={root} className="mof-reveal" data-reveal="loading" aria-hidden="true">
      <div ref={room} className="mof-room" />
      <canvas ref={back} />
      <canvas ref={gl} />
      <canvas ref={front} />
    </div>
  );
}

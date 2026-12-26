"use client";

import { UserIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from "react";
import { AvatarPicture } from "@/components/avatar-picture";
import { Button } from "@/components/button";
import {
  PROFILE_PICTURE_CHOSEN_MAX_BYTES,
  PROFILE_PICTURE_FRAME_PX,
  PROFILE_PICTURE_KEY_STEP,
  PROFILE_PICTURE_SENT_PX,
  PROFILE_PICTURE_SHOWN_PX,
  PROFILE_PICTURE_TYPES,
  PROFILE_PICTURE_ZOOM_MAX,
} from "@/lib/config";
import { pageScale } from "@/lib/page-scale";
import { initialOf } from "@/lib/profile/details";
import { sendPicture, sendPictureRemoval } from "@/lib/profile/picture-account";
import { myPictureAddress, NOT_A_PICTURE, PICTURE_NOT_SAVED, pictureTooBig, saysItIsAPicture } from "@/lib/profile/picture-wire";
import { useMyProfile } from "@/lib/profile/use-profile";

/** A file the person chose, opened: its pixels, and the address the browser gave it for drawing. */
type Chosen = { url: string; image: HTMLImageElement; width: number; height: number };

/** Where the square sits on the chosen picture: how far in, and the middle of the square, in the picture's own pixels. */
type Framing = { zoom: number; x: number; y: number };

/** The side of the square, in the picture's own pixels. */
const sideOf = (chosen: Chosen, zoom: number) => Math.min(chosen.width, chosen.height) / zoom;

/** The framing with its square kept inside the picture. */
function kept(chosen: Chosen, { zoom, x, y }: Framing): Framing {
  const within = Math.min(Math.max(zoom, 1), PROFILE_PICTURE_ZOOM_MAX);
  const half = sideOf(chosen, within) / 2;
  const hold = (middle: number, length: number) => Math.min(Math.max(middle, half), length - half);
  return { zoom: within, x: hold(x, chosen.width), y: hold(y, chosen.height) };
}

/** Opens a file as a picture, or says why it cannot be one. */
async function open(file: File): Promise<Chosen | string> {
  if (!saysItIsAPicture(file.type)) return NOT_A_PICTURE;
  if (file.size > PROFILE_PICTURE_CHOSEN_MAX_BYTES) return pictureTooBig(PROFILE_PICTURE_CHOSEN_MAX_BYTES);
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth === 0 || image.naturalHeight === 0) throw new Error("A picture with no pixels.");
    return { url, image, width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    // A file with a picture's name that is not one.
    URL.revokeObjectURL(url);
    return NOT_A_PICTURE;
  }
}

/** Draws the framed square as a file to send. Nothing is lost in it: the server makes the kept picture. Null when the browser cannot. */
function drawSquare(chosen: Chosen, framing: Framing): Promise<Blob | null> {
  const side = sideOf(chosen, framing.zoom);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.max(1, Math.min(PROFILE_PICTURE_SENT_PX, Math.round(side)));
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);
  context.imageSmoothingQuality = "high";
  context.drawImage(chosen.image, framing.x - side / 2, framing.y - side / 2, side, side, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

type ProfilePictureProps = {
  /** True while something beside this is running, such as the form it sits over, so the two never run at once. */
  busy?: boolean;
};

/**
 * A person's own profile picture (#371), on the welcome step and on Account: the picture they have, or their
 * initial, and a way to add, change or remove it. A chosen file is framed in a square first, by dragging it,
 * with the arrow keys, and with the zoom. Nothing is sent until "Save".
 *
 * The browser only helps the person frame it. The server reads what is sent as it would any file
 * (lib/profile/picture.ts), and what is drawn afterwards is the picture the server kept.
 *
 * It draws nothing on a copy of the site with no database, which keeps no pictures. While the profile is on its
 * way it is the same row with nothing to press, so what is under it does not move.
 */
export function ProfilePicture({ busy = false }: ProfilePictureProps) {
  const { status, keptIn, details, picture, showPicture } = useMyProfile();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [framing, setFraming] = useState<Framing>({ zoom: 1, x: 0, y: 0 });
  const [working, setWorking] = useState<"saving" | "removing" | null>(null);
  const [problem, setProblem] = useState("");
  // Read out to a person who cannot see the picture change.
  const [said, setSaid] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  // Where the pointer was at the last move, while the picture is dragged.
  const dragged = useRef<{ x: number; y: number } | null>(null);
  // What takes the keyboard once the next change is on the page.
  const focusNext = useRef<"frame" | "choose" | null>(null);
  const zoomId = useId();

  // The browser keeps a chosen file open until it is told to let go.
  useEffect(() => {
    if (!chosen) return;
    return () => URL.revokeObjectURL(chosen.url);
  }, [chosen]);

  // After every draw, because the frame and the button are only there once the change is drawn.
  useEffect(() => {
    const target = focusNext.current === "frame" ? frame.current : focusNext.current === "choose" ? chooseButton.current : null;
    if (!target || target.matches(":disabled")) return;
    focusNext.current = null;
    target.focus();
  });

  if (status === "failed" || keptIn === "browser") return null;

  const locked = busy || working !== null || status !== "ready";
  const initial = initialOf(details?.displayName ?? "");

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const [file] = event.target.files ?? [];
    // Emptied, so choosing the same file again is still a choice.
    event.target.value = "";
    if (!file) return;
    setProblem("");
    setSaid("");
    const opened = await open(file);
    if (typeof opened === "string") return setProblem(opened);
    setChosen(opened);
    setFraming(kept(opened, { zoom: 1, x: opened.width / 2, y: opened.height / 2 }));
    // The arrow keys move the picture from the start.
    focusNext.current = "frame";
  }

  function close() {
    setChosen(null);
    focusNext.current = "choose";
  }

  async function save() {
    if (!chosen || locked) return;
    setWorking("saving");
    setProblem("");
    const square = await drawSquare(chosen, framing);
    const result = square ? await sendPicture(square) : { ok: false as const, reason: PICTURE_NOT_SAVED };
    setWorking(null);
    if (!result.ok) return setProblem(result.reason);
    showPicture(result.picture);
    setSaid("Picture saved");
    close();
  }

  async function remove() {
    if (locked) return;
    setWorking("removing");
    setProblem("");
    setSaid("");
    const result = await sendPictureRemoval();
    setWorking(null);
    if (!result.ok) return setProblem(result.reason);
    showPicture(result.picture);
    setSaid("Picture removed");
    focusNext.current = "choose";
  }

  /** Moves the picture under the square by a distance in the frame's own pixels. */
  function move(chosenNow: Chosen, right: number, down: number) {
    const perPixel = sideOf(chosenNow, framing.zoom) / PROFILE_PICTURE_FRAME_PX;
    // Dragging the picture right shows what is further left.
    setFraming((now) => kept(chosenNow, { ...now, x: now.x - right * perPixel, y: now.y - down * perPixel }));
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (locked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragged.current = { x: event.clientX, y: event.clientY };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!dragged.current || !chosen) return;
    // A pointer counts in screen pixels, and the frame in the page's own (lib/page-scale.ts).
    const scale = pageScale();
    move(chosen, (event.clientX - dragged.current.x) / scale, (event.clientY - dragged.current.y) / scale);
    dragged.current = { x: event.clientX, y: event.clientY };
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!chosen || locked) return;
    const step = PROFILE_PICTURE_FRAME_PX * PROFILE_PICTURE_KEY_STEP;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    const by = moves[event.key];
    if (!by) return;
    // The page stays where it is.
    event.preventDefault();
    move(chosen, by[0], by[1]);
  }

  if (chosen) {
    // How many of the frame's pixels one of the picture's pixels takes.
    const scale = PROFILE_PICTURE_FRAME_PX / sideOf(chosen, framing.zoom);
    return (
      <div className="grid gap-4">
        <div
          ref={frame}
          tabIndex={0}
          role="application"
          aria-label="Move the picture with the arrow keys"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (dragged.current = null)}
          onPointerCancel={() => (dragged.current = null)}
          onKeyDown={onKeyDown}
          data-picture-frame
          className="relative cursor-grab touch-none overflow-hidden rounded-button bg-raised select-none active:cursor-grabbing"
          style={{ width: PROFILE_PICTURE_FRAME_PX, height: PROFILE_PICTURE_FRAME_PX }}
        >
          {/* The file the person chose, drawn by their own browser. It has gone nowhere yet. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={chosen.url}
            alt=""
            draggable={false}
            className="pointer-events-none absolute max-w-none"
            style={{
              width: chosen.width * scale,
              height: chosen.height * scale,
              left: PROFILE_PICTURE_FRAME_PX / 2 - framing.x * scale,
              top: PROFILE_PICTURE_FRAME_PX / 2 - framing.y * scale,
            }}
          />
          {/* A picture is drawn as a circle everywhere, so what falls outside one is dimmed. */}
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_120px] shadow-bg/70" />
        </div>

        <div className="flex items-center gap-3" style={{ width: PROFILE_PICTURE_FRAME_PX }}>
          <label htmlFor={zoomId} className="text-sm font-semibold">
            Zoom
          </label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={PROFILE_PICTURE_ZOOM_MAX}
            step={0.01}
            value={framing.zoom}
            disabled={locked}
            onChange={(event) => setFraming((now) => kept(chosen, { ...now, zoom: Number(event.target.value) }))}
            className="h-11 min-w-0 flex-1 cursor-pointer accent-ink disabled:cursor-default disabled:opacity-40"
          />
        </div>

        {problem && (
          <p role="alert" className="text-sm">
            {problem}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={locked} aria-busy={working === "saving"}>
            Save
          </Button>
          <Button variant="quiet" onClick={close} disabled={locked}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-4">
        <span
          className={`relative grid flex-none place-items-center overflow-hidden rounded-full text-[28px] font-bold ${initial ? "bg-ink text-bg" : "bg-raised text-soft"}`}
          style={{ width: PROFILE_PICTURE_SHOWN_PX, height: PROFILE_PICTURE_SHOWN_PX }}
        >
          <span aria-hidden="true" className="grid">
            {initial || <UserIcon className="size-8" />}
          </span>
          {picture && <AvatarPicture key={picture} src={myPictureAddress(picture)} alt="Your picture" />}
        </span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <input
            ref={fileInput}
            type="file"
            accept={PROFILE_PICTURE_TYPES.join(",")}
            onChange={choose}
            hidden
            aria-label={picture ? "Change picture" : "Add picture"}
            data-picture-file
          />
          <Button ref={chooseButton} variant="quiet" onClick={() => fileInput.current?.click()} disabled={locked}>
            {picture ? "Change picture" : "Add picture"}
          </Button>
          {picture && (
            <Button variant="quiet" onClick={remove} disabled={locked} aria-busy={working === "removing"}>
              Remove picture
            </Button>
          )}
        </div>
      </div>
      {problem && (
        <p role="alert" className="mt-3 text-sm">
          {problem}
        </p>
      )}
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}

/** The picture as a part of the Account page, under its own heading. Nothing on a copy of the site that keeps no pictures. */
export function ProfilePictureSection() {
  const { status, keptIn } = useMyProfile();
  if (status === "failed" || keptIn === "browser") return null;
  return (
    <section aria-labelledby="picture" className="mt-7 max-w-[560px]">
      <h3 id="picture" className="text-xl leading-tight font-semibold">
        Picture
      </h3>
      <div className="mt-4">
        <ProfilePicture />
      </div>
    </section>
  );
}

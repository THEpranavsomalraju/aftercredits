import type { ComponentProps, ReactNode } from "react";

type PosterCornerProps = Omit<ComponentProps<"button">, "children" | "className"> & {
  /** What the button does, with the film's name: "Remove Orbit from Want to watch". It is read out, not shown. */
  label: string;
  /** A filled white disc that always shows, as the mark of a saved film. */
  marked?: boolean;
  /** Set this on the second button of a poster, and it sits under the first. */
  second?: boolean;
  /** The icon. */
  children: ReactNode;
};

/**
 * A small round button in the top corner of a poster. Put it in an element with
 * the classes "poster-spot relative", next to the poster.
 *
 * With a mouse it shows only while the pointer is over the poster or the
 * keyboard is on it, so a wall of posters is not a wall of buttons. On a touch
 * screen, where nothing can hover, it always shows. The .poster-corner rule in
 * app/globals.css does that.
 */
export function PosterCorner({ label, marked = false, second = false, children, ...props }: PosterCornerProps) {
  return (
    <button
      type="button"
      aria-label={label}
      data-marked={marked || undefined}
      // The button is a full touch target. The disc inside it is the part that is drawn.
      className={`poster-corner group/corner absolute right-0 grid size-11 cursor-pointer place-items-center transition-opacity duration-150 ease-out disabled:cursor-default ${
        // The two discs end up 8px apart, the same as the first is from the poster's edges.
        second ? "top-9" : "top-0"
      }`}
      {...props}
    >
      <span
        aria-hidden="true"
        className={`grid size-7 place-items-center rounded-full transition-[scale,background-color] duration-150 ease-out group-active/corner:scale-[0.92] group-disabled/corner:opacity-40 ${
          marked ? "bg-ink text-bg" : "bg-bg/85 text-ink inset-ring inset-ring-ink/25 group-hover/corner:bg-bg"
        }`}
      >
        {children}
      </span>
    </button>
  );
}

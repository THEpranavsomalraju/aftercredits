import type { ComponentProps } from "react";

export type ButtonVariant = "white" | "accent" | "quiet" | "outlined";

const base =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-button px-5 font-semibold " +
  "transition-[scale,background-color] duration-150 ease-out active:scale-[0.97] " +
  "disabled:pointer-events-none disabled:cursor-default disabled:opacity-40";

const variants: Record<ButtonVariant, string> = {
  white: "bg-ink text-bg hover:bg-ink/90",
  accent: "bg-accent text-bg hover:bg-accent/90",
  quiet: "bg-raised text-ink hover:bg-line",
  outlined: "text-soft inset-ring inset-ring-line hover:text-ink",
};

/**
 * The classes for a button look. Use this to make a link look like a button:
 * <Link className={buttonClass("white")} href="/films">Browse films</Link>
 */
export function buttonClass(variant: ButtonVariant = "white"): string {
  return `${base} ${variants[variant]}`;
}

type ButtonProps = ComponentProps<"button"> & { variant?: ButtonVariant };

/**
 * White is the main action, and accent is the main action on a page colored by a film.
 * Quiet is a second choice, and outlined shows a state such as "Following".
 */
export function Button({ variant = "white", type = "button", className = "", ...props }: ButtonProps) {
  return <button type={type} className={`${buttonClass(variant)} ${className}`} {...props} />;
}

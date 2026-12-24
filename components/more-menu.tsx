"use client";

import { DotsThreeIcon } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export type MoreMenuItem = { label: string; onSelect: () => void };

type MoreMenuProps = {
  /** What the button is called, for someone who cannot see its three dots. */
  label: string;
  items: MoreMenuItem[];
  /** Runs as the menu opens. */
  onOpen?: () => void;
  /**
   * Which edge of the button the menu lines up with. "side" is for the profile's side column: the left edge on a
   * phone and the right edge on a wide screen. "end" is always the right edge, for a button at the end of a row.
   */
  align?: "side" | "end";
  /** A smaller button, for a row of a list. The place to press is still 44 pixels. */
  small?: boolean;
};

/**
 * A button of three dots that opens a short menu of things to do: the place for what is done rarely.
 * By keyboard: Enter or Space opens it with the first item in focus, the arrow keys move, Escape closes it and
 * goes back to the button, and Tab closes it and moves on. A press anywhere else closes it.
 */
export function MoreMenu({ label, items, onOpen, align = "side", small = false }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    function closeFromOutside(event: PointerEvent) {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", closeFromOutside);
    return () => document.removeEventListener("pointerdown", closeFromOutside);
  }, [open]);

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      all[(at + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    }
    if (event.key === "Tab") setOpen(false);
  }

  return (
    <span ref={holder} className="relative inline-flex">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className={`grid cursor-pointer place-items-center rounded-button text-soft transition-colors duration-150 ease-out hover:bg-raised hover:text-ink ${
          small ? "tap-room size-9" : "size-11"
        } ${open ? "bg-raised text-ink" : ""}`}
      >
        <DotsThreeIcon aria-hidden="true" weight="bold" className="size-6" />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          // Under the button, opening toward the side with room: rightward on a phone, and leftward in the
          // profile's side column, which cuts off whatever reaches past its edge.
          className={`absolute top-full z-10 mt-1 min-w-[190px] animate-[settle_0.15s_ease-out_both] rounded-lg border border-line bg-raised p-[5px] shadow-[0_10px_30px_rgb(0_0_0/0.5)] motion-reduce:animate-none ${
            align === "end" ? "right-0" : "left-0 lg:right-0 lg:left-auto"
          }`}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                button.current?.focus();
                item.onSelect();
              }}
              className="flex min-h-11 w-full cursor-pointer items-center rounded-poster px-2.5 text-left hover:bg-line focus-visible:bg-line focus-visible:outline-none! pointer-fine:min-h-[38px]"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

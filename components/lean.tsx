"use client";

import type { PointerEvent, ReactNode } from "react";

/**
 * Makes what is inside lean toward the pointer, like tilting a card in your hand.
 * This only records where the pointer is. The .lean rule in app/globals.css does
 * the tilting, and turns it off on touch screens and for reduced motion.
 */
export function Lean({ children }: { children: ReactNode }) {
  function follow(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    // Where the pointer is across the box: -0.5 at one edge, 0 in the middle, 0.5 at the other.
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    event.currentTarget.style.setProperty("--lean-x", x.toFixed(3));
    event.currentTarget.style.setProperty("--lean-y", y.toFixed(3));
  }

  function settle(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.style.removeProperty("--lean-x");
    event.currentTarget.style.removeProperty("--lean-y");
  }

  return (
    <div className="lean" onPointerMove={follow} onPointerLeave={settle}>
      {children}
    </div>
  );
}

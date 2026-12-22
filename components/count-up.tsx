"use client";

import { useLayoutEffect, useRef } from "react";
import { formatScore } from "@/lib/format";

// How long the number takes to arrive, in milliseconds.
const DURATION = 900;

/**
 * A score that counts up from zero when it appears. The real number is in the
 * page from the start, so it is right without JavaScript and for screen
 * readers. People who prefer reduced motion see it without the counting.
 */
export function CountUp({ to }: { to: number }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const start = performance.now();
    let frame = requestAnimationFrame(function draw(now) {
      const progress = Math.min(1, (now - start) / DURATION);
      // Fast at first, slowing as it nears the number.
      element.textContent = formatScore(to * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(draw);
    });
    element.textContent = formatScore(0);

    return () => {
      cancelAnimationFrame(frame);
      element.textContent = formatScore(to);
    };
  }, [to]);

  return (
    <>
      <span ref={ref} aria-hidden="true">
        {formatScore(to)}
      </span>
      <span className="sr-only">{formatScore(to)}</span>
    </>
  );
}

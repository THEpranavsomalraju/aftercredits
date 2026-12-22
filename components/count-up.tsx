"use client";

import { useLayoutEffect, useRef } from "react";
import { formatScore } from "@/lib/format";

// How long the number takes to arrive, in milliseconds.
const DURATION = 900;

/**
 * A number that counts up from zero when it appears. It is written as a score
 * ("4.0") unless `format` says otherwise. The real number is in the
 * page from the start, so it is right without JavaScript and for screen
 * readers. People who prefer reduced motion see it without the counting.
 */
export function CountUp({ to, format = formatScore }: { to: number; format?: (value: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const start = performance.now();
    let frame = requestAnimationFrame(function draw(now) {
      const progress = Math.min(1, (now - start) / DURATION);
      // Fast at first, slowing as it nears the number.
      element.textContent = format(to * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(draw);
    });
    element.textContent = format(0);

    return () => {
      cancelAnimationFrame(frame);
      element.textContent = format(to);
    };
  }, [to, format]);

  return (
    <>
      <span ref={ref} aria-hidden="true">
        {format(to)}
      </span>
      <span className="sr-only">{format(to)}</span>
    </>
  );
}

import { describe, expect, it } from "vitest";
import { nearestOffset, restAfterFlick, springStep, wrapIndex } from "./carousel-motion";

describe("wrapIndex", () => {
  it("loops past either end", () => {
    expect(wrapIndex(7, 6)).toBe(1);
    expect(wrapIndex(-1, 6)).toBe(5);
    expect(wrapIndex(3, 6)).toBe(3);
  });

  it("is 0 when there is nothing to show", () => {
    expect(wrapIndex(4, 0)).toBe(0);
  });
});

describe("nearestOffset", () => {
  it("measures from the position", () => {
    expect(nearestOffset(2, 0, 6)).toBe(2);
    expect(nearestOffset(1, 1.5, 6)).toBe(-0.5);
  });

  it("goes the short way round the loop", () => {
    expect(nearestOffset(5, 0, 6)).toBe(-1);
    expect(nearestOffset(0, 5, 6)).toBe(1);
    expect(nearestOffset(0, 12, 6)).toBe(0);
  });
});

describe("restAfterFlick", () => {
  it("stays on the nearest poster when let go gently", () => {
    expect(restAfterFlick(2.3, 0)).toBe(2);
    expect(restAfterFlick(2.6, 0)).toBe(3);
  });

  it("carries further on a fast flick, but only so far", () => {
    expect(restAfterFlick(2, 8)).toBe(3);
    expect(restAfterFlick(2, -100)).toBe(-1);
    expect(restAfterFlick(2, 100)).toBe(5);
  });
});

describe("springStep", () => {
  it("settles on the target without passing it", () => {
    let position = 0;
    let speed = 0;
    let furthest = 0;
    for (let frame = 0; frame < 240; frame++) {
      [position, speed] = springStep(position, speed, 1, 1 / 60);
      furthest = Math.max(furthest, position);
    }
    expect(position).toBeCloseTo(1, 3);
    expect(speed).toBeCloseTo(0, 3);
    expect(furthest).toBeLessThanOrEqual(1.001);
  });
});

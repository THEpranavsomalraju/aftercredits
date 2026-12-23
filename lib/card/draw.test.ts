import { describe, expect, it } from "vitest";
import { paletteFrom } from "./draw";

const tokens: Record<string, string> = {
  field: "#0b0a09",
  black: "#040404",
  light: "#f3ead6",
  burn: "#fff3dc",
  glow: "#ff461c",
  "glow-core": "#ff8a3c",
  paper: "#e8dfcb",
  "paper-ink": "#1b1814",
  "paper-soft": "#6a6052",
  room: "#070605",
};

describe("paletteFrom", () => {
  it("reads every colour of the card from its token", () => {
    expect(paletteFrom((name) => ` ${tokens[name]} `)).toEqual({
      field: "#0b0a09",
      black: "#040404",
      light: "#f3ead6",
      burn: "#fff3dc",
      glow: "#ff461c",
      glowCore: "#ff8a3c",
      paper: "#e8dfcb",
      paperInk: "#1b1814",
      paperSoft: "#6a6052",
      room: "#070605",
    });
  });

  it("gives nothing when the page's styles have not arrived, so nothing is drawn from an empty colour", () => {
    expect(paletteFrom(() => "")).toBeNull();
  });

  it("gives nothing when one token is missing or is not a six-figure colour", () => {
    expect(paletteFrom((name) => (name === "glow" ? "" : tokens[name]))).toBeNull();
    expect(paletteFrom((name) => (name === "black" ? "#000" : tokens[name]))).toBeNull();
    expect(paletteFrom((name) => (name === "paper" ? "rgb(232, 223, 203)" : tokens[name]))).toBeNull();
  });
});

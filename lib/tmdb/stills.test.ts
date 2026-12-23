import { describe, expect, it } from "vitest";
import { STILL_FALLBACK_MIN_WIDTH, STILL_MIN_WIDTH } from "@/lib/config";
import { pickStill, stillsPath } from "./stills";

// Made-up pictures, in the shape TMDB lists them.
const picture = (file_path: string, extra: object = {}) => ({
  file_path,
  width: 3840,
  height: 2160,
  iso_639_1: null,
  vote_average: 5,
  vote_count: 10,
  ...extra,
});

describe("stillsPath", () => {
  it("asks only for pictures with no words on them", () => {
    expect(stillsPath(238)).toBe("/movie/238/images?include_image_language=null");
  });
});

describe("pickStill", () => {
  it("picks the best voted wide picture and gives its size", () => {
    const answer = { backdrops: [picture("/fine.jpg"), picture("/loved.jpg", { vote_average: 7, vote_count: 30 })] };
    expect(pickStill(answer, "/fine.jpg")).toEqual({ path: "/loved.jpg", width: 3840, height: 2160 });
  });

  it("does not let a handful of votes beat many", () => {
    const answer = {
      backdrops: [picture("/two-votes.jpg", { vote_average: 10, vote_count: 2 }), picture("/many.jpg", { vote_average: 7, vote_count: 40 })],
    };
    expect(pickStill(answer, null)?.path).toBe("/many.jpg");
  });

  it("never picks a picture with words on it", () => {
    const answer = { backdrops: [picture("/title-card.jpg", { iso_639_1: "en", vote_average: 9, vote_count: 90 }), picture("/frame.jpg")] };
    expect(pickStill(answer, "/title-card.jpg")?.path).toBe("/frame.jpg");
  });

  it("leaves out a picture too narrow to be sharp", () => {
    const narrow = picture("/narrow.jpg", { width: STILL_MIN_WIDTH - 1, height: 1079, vote_average: 9, vote_count: 90 });
    expect(pickStill({ backdrops: [narrow, picture("/wide.jpg")] }, null)?.path).toBe("/wide.jpg");
  });

  it("falls back to the default picture when none is wide enough", () => {
    const narrow = (path: string) => picture(path, { width: 1280, height: 720 });
    const answer = { backdrops: [narrow("/other.jpg"), narrow("/default.jpg")] };
    expect(pickStill(answer, "/default.jpg")).toEqual({ path: "/default.jpg", width: 1280, height: 720 });
  });

  it("picks nothing when the default picture is too narrow to stretch across a screen", () => {
    const small = picture("/default.jpg", { width: STILL_FALLBACK_MIN_WIDTH - 1, height: 719 });
    expect(pickStill({ backdrops: [small] }, "/default.jpg")).toBeNull();
  });

  it("picks the wider of two pictures voted the same", () => {
    const answer = { backdrops: [picture("/hd.jpg", { width: 1920, height: 1080 }), picture("/4k.jpg")] };
    expect(pickStill(answer, null)?.path).toBe("/4k.jpg");
  });

  it("picks nothing when the default picture has words on it and nothing else will do", () => {
    const answer = { backdrops: [picture("/default.jpg", { iso_639_1: "en" })] };
    expect(pickStill(answer, "/default.jpg")).toBeNull();
    expect(pickStill({ backdrops: [] }, "/default.jpg")).toBeNull();
  });

  it("takes the hand-picked still while TMDB still has it", () => {
    const answer = { backdrops: [picture("/collage.jpg", { vote_average: 8, vote_count: 50 }), picture("/frame.jpg")] };
    expect(pickStill(answer, "/collage.jpg", "/frame.jpg")?.path).toBe("/frame.jpg");
    expect(pickStill(answer, "/collage.jpg", "/gone.jpg")?.path).toBe("/collage.jpg");
  });

  it("skips a picture it cannot read", () => {
    expect(pickStill({ backdrops: [{ file_path: "no-slash.jpg" }, picture("/frame.jpg")] }, null)?.path).toBe("/frame.jpg");
  });

  it("throws on an answer that is not a list of pictures", () => {
    expect(() => pickStill({ status_message: "Invalid id" }, null)).toThrow();
  });
});

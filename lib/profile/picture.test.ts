import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { PROFILE_PICTURE_KEPT_MAX_BYTES, PROFILE_PICTURE_MAX_BYTES, PROFILE_PICTURE_MAX_SIDE_PX, PROFILE_PICTURE_PX } from "@/lib/config";
import { kindOf, makeKeptPicture, type KeptPicture } from "./picture";
import { pictureVersionSchema } from "./picture-wire";

// Every picture here is made in this file, from plain colours and noise. None is of anybody.

const RED = { r: 200, g: 30, b: 30 };
const GREEN = { r: 30, g: 200, b: 30 };

/** A plain picture of one colour. */
const plain = (width: number, height: number, background = RED) => sharp({ create: { width, height, channels: 3, background } });

/** A picture wider than tall: red at both ends and green over the middle third. */
async function redGreenRed(side: number) {
  const green = await plain(side, side, GREEN).png().toBuffer();
  return plain(side * 3, side).composite([{ input: green, left: side, top: 0 }]);
}

/** The colour of one pixel of a kept picture. */
async function pixel(kept: KeptPicture, x: number, y: number) {
  const { data, info } = await sharp(kept.image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  return { r: data[at], g: data[at + 1], b: data[at + 2] };
}

const isGreen = (colour: { r: number; g: number; b: number }) => colour.g > 150 && colour.r < 90 && colour.b < 90;
const isRed = (colour: { r: number; g: number; b: number }) => colour.r > 150 && colour.g < 90 && colour.b < 90;

async function kept(file: Uint8Array): Promise<KeptPicture> {
  const made = await makeKeptPicture(file);
  if (typeof made === "string") throw new Error(`refused as ${made}`);
  return made;
}

describe("kindOf", () => {
  it("reads the kind of a file from its first bytes, whatever it is called", async () => {
    expect(kindOf(await plain(8, 8).jpeg().toBuffer())).toBe("image/jpeg");
    expect(kindOf(await plain(8, 8).png().toBuffer())).toBe("image/png");
    expect(kindOf(await plain(8, 8).webp().toBuffer())).toBe("image/webp");
  });

  it("knows no other kind", async () => {
    expect(kindOf(await plain(8, 8).gif().toBuffer())).toBeNull();
    expect(kindOf(await plain(8, 8).tiff().toBuffer())).toBeNull();
    expect(kindOf(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(kindOf(new TextEncoder().encode("RIFF____WAVEfmt "))).toBeNull();
    expect(kindOf(new Uint8Array())).toBeNull();
  });
});

describe("makeKeptPicture", () => {
  it("makes one square WebP picture of the kept size from each kind of file", async () => {
    for (const file of [await plain(900, 600).jpeg().toBuffer(), await plain(300, 700).png().toBuffer(), await plain(512, 512).webp().toBuffer()]) {
      const made = await kept(file);
      const { format, width, height } = await sharp(made.image).metadata();
      expect({ format, width, height }).toEqual({ format: "webp", width: PROFILE_PICTURE_PX, height: PROFILE_PICTURE_PX });
      expect(pictureVersionSchema.safeParse(made.version).success).toBe(true);
      expect(isRed(await pixel(made, 10, 10))).toBe(true);
    }
  });

  it("cuts the square itself, about the middle, and never trusts the file to be square", async () => {
    const made = await kept(await (await redGreenRed(200)).png().toBuffer());
    for (const [x, y] of [[4, 4], [128, 128], [251, 251], [4, 251]]) expect(isGreen(await pixel(made, x, y)), `${x},${y}`).toBe(true);
  });

  it("makes a small picture larger, so every kept picture is one size", async () => {
    const { width, height } = await sharp((await kept(await plain(20, 30).png().toBuffer())).image).metadata();
    expect([width, height]).toEqual([PROFILE_PICTURE_PX, PROFILE_PICTURE_PX]);
  });

  it("leaves out where and when a photo was taken, and everything else a file carries beside its pixels", async () => {
    const photo = await plain(400, 300)
      .jpeg()
      .withExif({
        IFD0: { Make: "Made-up Camera", Copyright: "Nobody", Artist: "Made Up" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "0/1 7/1 0/1" },
      })
      .withIccProfile("p3")
      .toBuffer();
    // The file that came in does carry them.
    const before = await sharp(photo).metadata();
    expect(before.exif).toBeDefined();
    expect(before.icc).toBeDefined();
    expect(Buffer.from(photo).includes("Made-up Camera")).toBe(true);

    const made = await kept(photo);
    const after = await sharp(made.image).metadata();
    expect(after.exif).toBeUndefined();
    expect(after.icc).toBeUndefined();
    expect(after.xmp).toBeUndefined();
    expect(after.iptc).toBeUndefined();
    for (const word of ["Made-up Camera", "Nobody", "Made Up", "GPS", "Exif"]) expect(made.image.includes(word), word).toBe(false);
  });

  it("turns a photo the way its camera held it, before the note that says so is left out", async () => {
    // Stored on its side: green over the top half of the file, and a note that the top is really the right-hand edge.
    const green = await plain(200, 100, GREEN).png().toBuffer();
    const onItsSide = await plain(200, 200).composite([{ input: green, left: 0, top: 0 }]).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect((await sharp(onItsSide).metadata()).orientation).toBe(6);
    // Turned, the green half is on the right.
    const made = await kept(onItsSide);
    expect(isRed(await pixel(made, 40, 40))).toBe(true);
    expect(isRed(await pixel(made, 40, 215))).toBe(true);
    expect(isGreen(await pixel(made, 215, 40))).toBe(true);
    expect(isGreen(await pixel(made, 215, 215))).toBe(true);
    expect((await sharp(made.image).metadata()).orientation).toBeUndefined();
  });

  it("gives the same picture the same name, and another picture another", async () => {
    const one = await kept(await plain(64, 64).png().toBuffer());
    const again = await kept(await plain(64, 64).png().toBuffer());
    const other = await kept(await plain(64, 64, GREEN).png().toBuffer());
    expect(again.version).toBe(one.version);
    expect(other.version).not.toBe(one.version);
  });

  it("keeps even the busiest picture well under what the database allows", async () => {
    const noise = await sharp({ create: { width: 512, height: 512, channels: 3, background: RED, noise: { type: "gaussian", mean: 128, sigma: 70 } } }).png().toBuffer();
    expect((await kept(noise)).image.length).toBeLessThan(PROFILE_PICTURE_KEPT_MAX_BYTES / 2);
  });

  it("refuses a file that is not a picture, whatever it says it is", async () => {
    const png = await plain(64, 64).png().toBuffer();
    const refused: Record<string, Uint8Array> = {
      "text with a picture's name": new TextEncoder().encode("This is not a picture, though it is called picture.png."),
      "nothing at all": new Uint8Array(),
      "a GIF": await plain(8, 8).gif().toBuffer(),
      "an SVG": new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'),
      "the first bytes of a PNG and then text": Buffer.concat([png.subarray(0, 8), Buffer.from("and then nothing a picture has")]),
      "half a PNG": png.subarray(0, Math.floor(png.length / 2)),
      "the first bytes of a JPEG and then text": Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("<script>alert(1)</script>")]),
      "a WebP header with nothing in it": Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 "),
    };
    for (const [what, file] of Object.entries(refused)) expect(await makeKeptPicture(file), what).toBe("not-a-picture");
  });

  it("refuses a file with too many bytes before it looks inside", async () => {
    const tooBig = new Uint8Array(PROFILE_PICTURE_MAX_BYTES + 1);
    tooBig.set(await plain(8, 8).png().toBuffer());
    expect(await makeKeptPicture(tooBig)).toBe("too-big");
  });

  it("refuses a picture with too many pixels along a side, and takes one right at the limit", async () => {
    expect(await makeKeptPicture(await plain(PROFILE_PICTURE_MAX_SIDE_PX + 1, 8).png().toBuffer())).toBe("too-large");
    expect(await makeKeptPicture(await plain(8, PROFILE_PICTURE_MAX_SIDE_PX + 1).png().toBuffer())).toBe("too-large");
    // More pixels in all than a square of the limit holds: the library refuses it before it is opened.
    expect(await makeKeptPicture(await plain(PROFILE_PICTURE_MAX_SIDE_PX + 600, PROFILE_PICTURE_MAX_SIDE_PX + 600).png().toBuffer())).toBe("too-large");
    expect(typeof (await makeKeptPicture(await plain(PROFILE_PICTURE_MAX_SIDE_PX, 8).png().toBuffer()))).toBe("object");
  });
});

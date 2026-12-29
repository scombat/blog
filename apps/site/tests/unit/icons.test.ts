// The icons drawn from public/favicon.svg (src/lib/icons.ts).
import { expect, test } from "vitest";
import { Resvg } from "@resvg/resvg-js";
import {
  APPLE_SIZE,
  ICO_SIZES,
  appleTouchIcon,
  faviconIco,
  ico,
  iconPng,
  iconSvg,
} from "../../src/lib/icons";

const PNG_SIGNATURE = "89504e470d0a1a0a";
/** Width and height written in the IHDR chunk of a PNG. */
const pngSize = (png: Uint8Array) => {
  const data = Buffer.from(png);
  expect(data.subarray(0, 8).toString("hex")).toBe(PNG_SIGNATURE);
  return [data.readUInt32BE(16), data.readUInt32BE(20)];
};
/** RGBA of the top-left pixel of the drawing at this size. */
const corner = (svg: string, size: number) => [
  ...new Resvg(svg, { fitTo: { mode: "width", value: size } })
    .render()
    .pixels.subarray(0, 4),
];

test("a PNG of the icon has the size asked for", () => {
  expect(pngSize(iconPng(32))).toEqual([32, 32]);
  expect(pngSize(iconPng(180))).toEqual([180, 180]);
});

test("favicon.ico holds one PNG per size, where its entries say", () => {
  const file = faviconIco();
  expect([file.readUInt16LE(0), file.readUInt16LE(2)]).toEqual([0, 1]);
  expect(file.readUInt16LE(4)).toBe(ICO_SIZES.length);
  let end = 6 + 16 * ICO_SIZES.length;
  ICO_SIZES.forEach((size, i) => {
    const entry = 6 + 16 * i;
    expect([file.readUInt8(entry), file.readUInt8(entry + 1)]).toEqual([
      size,
      size,
    ]);
    expect(file.readUInt16LE(entry + 6)).toBe(32);
    const length = file.readUInt32LE(entry + 8);
    const offset = file.readUInt32LE(entry + 12);
    expect(offset).toBe(end);
    expect(pngSize(file.subarray(offset, offset + length))).toEqual([
      size,
      size,
    ]);
    end = offset + length;
  });
  expect(file.length).toBe(end);
});

test("an .ico writes a 256 pixel image as size 0", () => {
  const file = ico([{ size: 256, png: new Uint8Array([1, 2, 3]) }]);
  expect([file.readUInt8(6), file.readUInt8(7)]).toEqual([0, 0]);
  expect(file.readUInt32LE(14)).toBe(3);
  expect([...file.subarray(22)]).toEqual([1, 2, 3]);
});

test("the Apple icon fills its square, the favicon keeps its rounded corners", () => {
  expect(pngSize(appleTouchIcon())).toEqual([APPLE_SIZE, APPLE_SIZE]);
  // Transparent corner on the favicon; the dark background (#171717) on the Apple icon.
  expect(corner(iconSvg(), APPLE_SIZE)[3]).toBe(0);
  expect(corner(iconSvg({ fullBleed: true }), APPLE_SIZE)).toEqual([
    0x17, 0x17, 0x17, 255,
  ]);
});

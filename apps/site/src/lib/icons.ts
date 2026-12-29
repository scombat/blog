// The icons browsers and phones ask for by convention, drawn at build from the one
// source, public/favicon.svg: /favicon.ico (asked by tools that never read the page)
// and /apple-touch-icon.png (iOS home screen). Rendered with resvg, as the Open
// Graph cards.
import { Resvg } from "@resvg/resvg-js";
import source from "../../public/favicon.svg?raw";

/** Sizes held by favicon.ico: tab, high-density tab, Windows shortcut. */
export const ICO_SIZES = [16, 32, 48] as const;
/** Size iOS asks for a home screen icon. */
export const APPLE_SIZE = 180;

/**
 * The favicon drawing. `fullBleed` removes the rounded corners of its background:
 * iOS cuts its own corners and paints what is transparent in black.
 */
export function iconSvg({ fullBleed = false } = {}): string {
  if (!fullBleed) return source;
  const square = source.replace(/(<rect\b[^>]*?)\s+rx="[^"]*"/, "$1");
  if (square === source) {
    throw new Error("favicon.svg: no rounded background to make full-bleed.");
  }
  return square;
}

/** A square PNG of the drawing, `size` pixels wide. */
export function iconPng(size: number, svg = iconSvg()): Buffer {
  return new Resvg(svg, { fitTo: { mode: "width", value: size } })
    .render()
    .asPng();
}

/**
 * An .ico file holding PNG images (read by every browser since Windows Vista): a
 * 6-byte header, one 16-byte entry per image, then the images.
 */
export function ico(images: readonly { size: number; png: Uint8Array }[]) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    // Width and height on one byte each; 0 stands for 256.
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt8(0, entry + 2); // no palette
    header.writeUInt8(0, entry + 3); // reserved
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

export const faviconIco = () =>
  ico(ICO_SIZES.map((size) => ({ size, png: iconPng(size) })));

export const appleTouchIcon = () =>
  iconPng(APPLE_SIZE, iconSvg({ fullBleed: true }));

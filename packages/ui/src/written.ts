import { typedHex } from "@grabient/engine/typed.ts";

/* A color a reader types or pastes, as its hex. */

let pen: CanvasRenderingContext2D | null | undefined;
/* any other color CSS writes, by the browser's own reading of it. A pen keeps the color it had where a text names none,
   so one read over black and over white alike is a color */
function named(text: string): string | null {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return null;
  for (const before of ["#000000", "#ffffff"]) {
    pen.fillStyle = before;
    pen.fillStyle = text;
    const read = String(pen.fillStyle);
    /* one that is not whole, or past sRGB, is written another way */
    if (read !== before) return /^#[0-9a-f]{6}$/.test(read) ? read : null;
  }
  return null;
}

/** A hex code, whole or in three digits, with or without its `#`, or a color by name, in rgb() or in hsl(); null for
    anything else. */
export const writtenColor = (text: string): string | null => typedHex(text) ?? named(text.trim());

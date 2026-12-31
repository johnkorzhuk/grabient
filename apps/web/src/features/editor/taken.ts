import type { Stop } from "@grabient/engine/curve.ts";
import type { Size, SizeChoice, Style } from "@grabient/engine/view.ts";
import type { Format } from "@grabient/ui/FormatStrip.tsx";

/* What the editor's strips offer, and the palette as they take it. What makes the copies and the files (formats.ts) is
   code of its own, which comes once the first screen is live. */

/* A strip's formats over a picture: Copy hands over the address, the CSS and the pictures, Download saves the files the
   site serves (the Markdown in the address's place), and Copy link copies those files' addresses. A format keeps its
   place as the mode turns, so only the first chip changes. */
export const STRIP_COPY: readonly Format[] = ["url", "css", "svg", "png"];
export const STRIP_FILES: readonly Format[] = ["md", "css", "svg", "png"];

/** The palette as it is taken: its view, its stops, and the pixels a picture of it is made at. */
export interface Taken {
  seed: string;
  style: Style;
  steps: number;
  angle: number;
  size: SizeChoice | null;
  pixels: Size;
  stops: readonly Stop[];
}

/** The reason a copy of a picture fails where the browser has no image clipboard. */
export const NO_IMAGE_CLIPBOARD = "no image clipboard";

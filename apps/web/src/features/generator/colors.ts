import type { Anchor, Palette } from "@grabient/engine";
import { hexToSrgb, lchToSrgb, toHex } from "@grabient/engine/color.ts";
import { clamp } from "@grabient/engine/math.ts";
import { K_MAX, K_MIN } from "@grabient/engine/palette.ts";
import { hexAnchor } from "@grabient/engine/spec.ts";
import { DEFAULT_STEPS, STEPS_MAX, STEPS_MIN } from "@grabient/engine/view.ts";

/* A palette as a list of colors, which is how the generator's reader works it: a color set, one more, one fewer, and
   the rest as they were. The editor's own edits hold a keyframe's hue to the lap it was on, so a color typed over
   another could lead the blend the long way round the wheel; here a color joins its neighbors the short way, and what
   is past them keeps the way it goes. The colors named are the colors given: each holds the hex its field shows,
   whatever is done to the others, and stands on a step, so the picture, the strip and the CSS all have it. Pure. */

const LAP = 360;
/* how far round the wheel a color more stands from the last */
const TURN = 45;
/** `h` in the lap nearest `near`. */
const nearest = (h: number, near: number) => h + LAP * Math.round((near - h) / LAP);

/** A color as the hex its field shows. A palette's own keyframe has a hue counted from the one before it, on a grid, so
    a color set beside it would move it by a hair. */
const held = (a: Anchor): Anchor =>
  hexAnchor(hexToSrgb(toHex(lchToSrgb(a.l, a.c, a.own ?? a.h)))!, a.h);

/** The palette with color `i` as `hex`, or null where the hex is none. */
export function withColor(P: Palette, i: number, hex: string): Palette | null {
  const rgb = hexToSrgb(hex);
  if (!rgb || !P.anchors[i]) return null;
  /* a gray takes the hue the blend has there */
  const rest = P.anchors.map(held);
  const color = hexAnchor(rgb, (rest[i - 1] ?? rest[i]).h);
  const next = rest[i + 1];
  const turn = next ? nearest(next.h, color.h) - next.h : 0;
  return {
    anchors: rest.map((a, j) => (j < i ? a : j === i ? color : { ...a, h: a.h + turn }))
  };
}

/** One color more at the end, or null at the most colors: further round the wheel the way the last two turn, and light
    where they end dark, so it is seen at once. What it is to be is the reader's to say. */
export function withOneMore(P: Palette): Palette | null {
  if (P.anchors.length >= K_MAX) return null;
  const [before, last] = P.anchors.slice(-2) as [Anchor, Anchor];
  const l = last.l > 0.85 ? 0.62 : last.l > 0.6 ? last.l + 0.14 : 0.78;
  const c = clamp(Math.max(last.c, before.c) * 0.8, 0.08, 0.15);
  const more = { l, c, h: last.h + (last.h < before.h ? -TURN : TURN) };
  return { anchors: [...P.anchors, more].map(held) };
}

/** The palette without color `i`, or null at the fewest colors. */
export const without = (P: Palette, i: number): Palette | null =>
  P.anchors.length > K_MIN && P.anchors[i]
    ? { anchors: P.anchors.filter((_, j) => j !== i).map(held) }
    : null;

/* a color stands on a step where the steps cut each stretch between two colors into as many parts */
const usual = (K: number) => Math.max(DEFAULT_STEPS, 2 * K - 1);
/** The steps a list of `K` colors is drawn in, each color on one: as many as `asked`, or as before, to the nearest that
    holds them all. A count no reader chose follows the colors, with a step at least between each two, where the blend
    keeps off the gray that lies between them in RGB. In the place of the editor's own rule (ops.ts `stepsAfter`). */
export function stepsHolding(before: number, KBefore: number, K: number, asked?: number): number {
  const by = K - 1;
  const steps = asked ?? (before === usual(KBefore) ? usual(K) : before);
  const parts = clamp(
    Math.round((steps - 1) / by),
    Math.ceil((STEPS_MIN - 1) / by),
    Math.floor((STEPS_MAX - 1) / by)
  );
  return parts * by + 1;
}

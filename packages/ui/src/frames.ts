import { msg, t } from "./i18n.ts";

/* The time frames a Rising list is read in, as the row of lists says them (ListNav.tsx), here and where a page the
   server drew takes the one a reader read last (apps/web/src/features/reading/rising.ts). */

export type Frame = "1w" | "3m" | "1y";
const FRAMES: Readonly<Record<Frame, { short: string; name: string }>> = {
  "1w": { short: msg("1w", "frame"), name: msg("Rising, 1 week") },
  "3m": { short: msg("3m", "frame"), name: msg("Rising, 3 months") },
  "1y": { short: msg("1y", "frame"), name: msg("Rising, 1 year") }
};
export const ALL_FRAMES = Object.keys(FRAMES) as Frame[];
/** A frame after Rising's name, short, and Rising in it said in full, for whoever hears it. */
export const frameWords = (frame: Frame) => ({
  short: t(FRAMES[frame].short, { $context: "frame" }),
  name: t(FRAMES[frame].name)
});

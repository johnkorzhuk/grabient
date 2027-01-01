import type { Style } from "@grabient/engine/view.ts";
import { msg } from "@grabient/i18n";

/* What the generator opens on, and the gradients a reader may start from. */

/** The page's own first gradient, two colors from opposite sides of the wheel: blended in RGB they meet in gray, so what
    Grabient does with them shows at once. */
export const FIRST = ["#1f3bff", "#ff8a3d"] as const;

/** A gradient to start from: one of the first palettes of a collection of Grabient's, under the collection's own title,
    which leads to the rest of it. The titles are the collections' as they read in each language. Each is drawn in the
    steps the page gives as many colors (colors.ts). */
export interface Start {
  /** the collection's address without the slash */
  slug: string;
  title: string;
  seed: string;
  style: Style;
  steps: number;
  angle: number;
}
export const STARTS: readonly Start[] = [
  {
    slug: "two-color-gradients",
    title: msg("Two color gradients"),
    seed: "kQTIPV6CvNg",
    style: "linearGradient",
    steps: 7,
    angle: 90
  },
  {
    slug: "three-color-gradients",
    title: msg("Three color gradients"),
    seed: "kCf9fbX_w3Ef_xwQ",
    style: "linearGradient",
    steps: 7,
    angle: 135
  },
  {
    slug: "sunset-gradients",
    title: msg("Sunset gradients"),
    seed: "kWwXQiUci8sJBvKwszvoB08Y",
    style: "linearGradient",
    steps: 9,
    angle: 135
  },
  {
    slug: "ocean-gradients",
    title: msg("Ocean gradients"),
    seed: "kYL2C8LM0_8bVv5buD3ca27HclPy",
    style: "linearGradient",
    steps: 11,
    angle: 180
  },
  {
    slug: "pastel-gradients",
    title: msg("Pastel gradients"),
    seed: "kUzkiw66E-e4YQltnUXg",
    style: "linearGradient",
    steps: 7,
    angle: 90
  },
  {
    slug: "rainbow-gradients",
    title: msg("Rainbow gradients"),
    seed: "kcnaASW8VDe06RLXyMVXj3GcTXRxLU8VTtBJ4",
    style: "angularGradient",
    steps: 15,
    angle: 0
  },
  {
    slug: "gold-gradients",
    title: msg("Gold gradients"),
    seed: "kUuVBAnpI83idRFRq72g",
    style: "linearGradient",
    steps: 7,
    angle: 135
  },
  {
    slug: "night-sky-gradients",
    title: msg("Night sky gradients"),
    seed: "kW7hndYC8_sk7Pu0tb5qCM94",
    style: "radialGradient",
    steps: 9,
    angle: 45
  }
];

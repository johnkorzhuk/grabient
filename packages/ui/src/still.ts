import { escape as escaped, ssr } from "@solidjs/web";
import { createContext, type Element } from "solid-js";
import styles from "./Icon.module.css";
import { ICONS, type IconName } from "./icons.data.ts";

/* The cards a feed leaves still (PaletteFeed, GroupFeed) are the server's markup and nothing else: no component of
   theirs ever runs in a browser. Drawn by the components, each of a card's five presses asked twenty properties of
   itself, and a list's twenty still cards were a third of its page's work. So on the server a card and its thumbs
   write their markup themselves where they stand still: the components' own to the byte, which still.test.tsx holds
   them to by drawing both ways, without the comments that mark where a hydrated page's parts begin and end. */

/** True inside what a feed leaves still: read on the server alone. */
export const StillContext = createContext(false);

/** Markup as a component's answer, with elements between its pieces. */
export const markup = (pieces: string[], ...holes: Element[]): Element =>
  (holes.length ? ssr(pieces, ...holes) : ssr(pieces[0]!)) as unknown as Element;
export const attr = (value: string): string => escaped(value, true) as string;
export const text = (value: string): string => escaped(value) as string;

/** An icon as Icon draws it. */
export const icon = (name: Exclude<IconName, "back">, size: number, fill = false): string =>
  `<svg class="${styles.icon}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name]}"></path></svg>`;

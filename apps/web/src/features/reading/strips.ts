import { codeFormat } from "../../lib/color-format.ts";
import styles from "../collections/colors.module.css";
import { copyNamed } from "../collections/strips.ts";
import { drawStrips, paletteStrips, stripsHtml } from "../collections/strips-draw.ts";
import type { CollectionItem } from "../collections/types.ts";
import type { ListView } from "../list/appearance.ts";
import { ownOf } from "./reading.ts";
import { stripsOf } from "./still.ts";

/* A still collection's palettes as strips of their colors in another view (collections/Colors.tsx): more colors or fewer
   with its steps, and the names and the links that follow it. Read off the page as it stands. */

/* the view each list of strips stands in, once it was drawn here */
const stands = new WeakMap<HTMLElement, ListView>();
/** Draws the palettes' strips anew in a view, over the one they stand in: `sent`, the server's, until they are drawn
    here. */
export function stripsIn(host: HTMLElement, sent: ListView, view: ListView): void {
  const list = stripsOf(host);
  if (!list) return;
  const was = stands.get(list) ?? sent;
  stands.set(list, view);
  const links = [...list.querySelectorAll("li > a")];
  const items = [...host.querySelectorAll<HTMLElement>("[data-item] [data-own]")].flatMap(
    (picture): CollectionItem[] => {
      const own = ownOf(picture);
      if (!own) return [];
      const { seed: kseed, look, style, steps, angle } = own;
      return [{ kseed, style, steps, angle, look, likes: 0, createdAt: 0, position: 0 }];
    }
  );
  /* a strip whose name is not what its colors called it was given one: the collection's title for it, or the one written
     for it, which stand in every view */
  const called = paletteStrips(items, null, was).map(strip => strip.name);
  const named = items.map((item, at) => {
    const said = links[at]?.textContent ?? "";
    return said && said !== called[at] ? { ...item, title: said } : item;
  });
  drawStrips(list, stripsHtml(paletteStrips(named, null, view), codeFormat(), copyNamed(), styles));
}

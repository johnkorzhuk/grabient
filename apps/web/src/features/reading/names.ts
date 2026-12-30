import { isSwatchStyle } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import { readOwn } from "../../lib/palette.ts";
import { cardPicture } from "../../lib/picture.ts";
import { nameOf } from "../gallery/drawing.ts";
import type { ListView } from "../list/appearance.ts";
import { ownOf, picturesIn } from "./reading.ts";
import { shownIn } from "./still.ts";

/* A palette with no title goes by what its colors are called, which follows the view it is drawn in. A still page's
   names are taken into another view here, on its cards and in the title of a list searched by a palette: words for
   whoever hears the page, so they come once the pictures and the links stand, and the code that names colors with
   them. */

/** Names the page's palettes in a view. */
export function nameIn(host: HTMLElement, view: ListView): void {
  for (const picture of picturesIn(host)) {
    const own = ownOf(picture);
    const card = picture.closest("article");
    if (!own || !card || card.closest("[data-alive]")) continue;
    const drawn = shownIn(own, view);
    const name = card.querySelector("[data-title]")?.textContent?.trim() ?? nameOf(drawn);
    card.setAttribute("aria-label", t("{name} palette", { name }));
    // bands drawn soft are a gradient
    const { style } = cardPicture(drawn);
    picture.setAttribute(
      "aria-label",
      t(isSwatchStyle(style) ? msg("{name} swatches") : msg("{name} gradient"), { name })
    );
    const edit = card.querySelector("a[href]");
    const words = t("Edit {name}", { name });
    edit?.setAttribute("aria-label", words);
    const said = edit?.querySelector("span");
    if (said) said.textContent = words;
  }
  const thumb = host.querySelector<HTMLElement>("[data-searched]");
  const own = readOwn(thumb?.dataset.searched);
  if (!thumb || !own) return;
  const name = nameOf(shownIn(own, view));
  thumb.dataset.tip = name;
  const said = thumb.querySelector("span:last-child");
  if (said) said.textContent = t("{name} palette", { name });
}

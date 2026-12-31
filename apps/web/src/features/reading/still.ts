import { gradientCss } from "@grabient/engine/css.ts";
import { type Style, sizeParam, viewSearch } from "@grabient/engine/view.ts";
import { delocalizePath, localHref, splitLocale } from "@grabient/i18n";
import { inTurn } from "@grabient/ui/turns.ts";
import { unreachable } from "../../app/connection.ts";
import { type Drawn, hexesOf, readOwn } from "../../lib/palette.ts";
import { searchOf } from "../../lib/route.ts";
import { isSeed } from "../editor/address.ts";
import { drawnIn, inOrder, type ListView, type ViewDraft, viewParams } from "../list/appearance.ts";
import { ownOf, picturesIn } from "./reading.ts";

/* What a still page needs of its markup: where a card's parts are, and the page taken into another view. */

/** A card's parts, as the server drew them. */
export interface CardParts {
  card: HTMLElement;
  /** the box the picture and its corners stand in */
  art: HTMLElement;
  picture: HTMLElement;
  own: Drawn;
}
/** The card an element stands in, or null outside one. */
export function cardOf(at: Element | null): CardParts | null {
  const card = at?.closest<HTMLElement>("article");
  const picture = card?.querySelector<HTMLElement>("[data-own]");
  const own = picture && ownOf(picture);
  return card && own ? { card, art: picture.parentElement!, picture, own } : null;
}

/** Has a card that is alive ask what an open card says, its title and who brought it, and make its copies, as its
    component does as the focus comes into it: a finger had opened it already. */
export const saysMore = (card: Element): void => {
  card.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
};
/** The same of a card whose picture the pointer is on already, which never comes onto it again. */
export const lit = (picture: Element): void => {
  picture.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
};

/* a picture is painted again only when it changes */
const painted = new WeakMap<HTMLElement, string>();

/** A palette's picture while the header's control sets the view: the draft, and the style a tile previews
    (gallery/drawing.ts picturedAs, whose module names palettes too, which no list's start carries). */
function pictured(own: Drawn, view: ListView, draft: ViewDraft | null, peek: Style | null): string {
  const drawn = drawnIn(own, view, draft);
  return gradientCss(hexesOf(drawn), peek ?? drawn.style, drawn.angle);
}
/** The palette a feed's title shows in place of its words (gallery/ListHeading.tsx): the one searched by, as a small
    picture that leads to it. */
const searched = (host: ParentNode) => {
  const thumb = host.querySelector<HTMLElement>("[data-searched]");
  const own = readOwn(thumb?.dataset.searched);
  return thumb && own ? { thumb, own } : null;
};

/** Draws every picture on the page in a view: the ones on screen at once, the rest a dozen a turn once the frame that shows
    those has been drawn, and `done` once every one is. A card already alive follows the view by itself. Returns the way
    to stop the rest. */
export function paintIn(o: {
  host: HTMLElement;
  view: ListView;
  draft: ViewDraft | null;
  peek: Style | null;
  done: () => void;
}): () => void {
  const { host, view, draft, peek } = o;
  const draw = (pictures: readonly HTMLElement[]) => {
    for (const picture of pictures) {
      if (picture.closest("[data-alive]")) continue;
      const own = ownOf(picture);
      if (!own) continue;
      const art = pictured(own, view, draft, peek);
      if (painted.get(picture) === art) continue;
      painted.set(picture, art);
      picture.style.background = art;
    }
  };
  const near: HTMLElement[] = [];
  const far: HTMLElement[] = [];
  for (const picture of picturesIn(host)) {
    const { top, bottom } = picture.getBoundingClientRect();
    (bottom > -100 && top < innerHeight + 100 ? near : far).push(picture);
  }
  const title = searched(host);
  if (title) title.thumb.style.background = pictured(title.own, view, draft, peek);
  draw(near);
  const rest = () => {
    draw(far.splice(0, 12));
    if (far.length) inTurn(rest, true);
    else o.done();
  };
  return inTurn(rest, true);
}

const LINKS = 'a[href^="/"]';
/** A palette's page as its card in this view leads there (gallery/drawing.ts paletteHref). */
const paletteLink = (own: Drawn, view: ListView): string =>
  localHref(`/${own.seed}${viewSearch({ ...drawnIn(own, view), size: view.size })}`);
/** The palettes a collection's strips of colors are of, in their order, which is the cards' (collections/Colors.tsx). */
export const stripsOf = (host: ParentNode) =>
  host.querySelector<HTMLElement>('[data-strips="palettes"]');
/** The palette a strip in the list of a collection's colors is of, by its place. */
function stripOwn(host: HTMLElement, link: Element): Drawn | null {
  const strip = link.closest('[data-strips="palettes"] > li');
  const at = strip ? [...strip.parentElement!.children].indexOf(strip) : -1;
  const picture = at < 0 ? null : host.querySelectorAll("[data-item] [data-own]")[at];
  return picture ? ownOf(picture) : null;
}
/** The links of the page's main part, or of a card, in a view, or the one about to be followed: a palette of the page's in
    the view its card draws it in, and every list, search and collection in the reader's. */
export function linkIn(
  host: HTMLElement,
  view: ListView,
  links: Iterable<HTMLAnchorElement> = (
    host.querySelector("main") ?? host
  ).querySelectorAll<HTMLAnchorElement>(LINKS)
): void {
  for (const link of links) {
    const said = link.getAttribute("href")!;
    const url = new URL(said, "https://grabient.invalid");
    const { path } = splitLocale(url.pathname);
    const seed = path.slice(1);
    let to = said;
    if (isSeed(seed)) {
      const own = [cardOf(link)?.own, stripOwn(host, link), searched(host)?.own].find(
        one => one?.seed === seed
      );
      if (own) to = paletteLink(own, view);
      else {
        // a color's kin (collections/strips-draw.ts), drawn in a view of their own at the reader's size
        const size = sizeParam(view.size);
        if (size) url.searchParams.set("size", size);
        else url.searchParams.delete("size");
        to = url.pathname + url.search;
      }
    } else if (!/^\/(?:mcp-server|login)|\./.test(path))
      to = localHref(
        delocalizePath(url.pathname).path +
          searchOf(inOrder(Object.fromEntries(url.searchParams), viewParams(view)))
      );
    if (to !== said) link.setAttribute("href", to);
  }
}

/** With no connection every way to what needs the server keeps its place and leads nowhere: the links, the search, and
    a heart or a list that would lead to sign in. The cards already alive say so themselves. Returns the way back. */
export function holdOffline(host: HTMLElement): () => void {
  const undo: (() => void)[] = [];
  for (const link of host.querySelectorAll<HTMLElement>('a[href^="/"]')) {
    const href = link.getAttribute("href")!;
    if (!unreachable(href)) continue;
    link.removeAttribute("href");
    link.setAttribute("aria-disabled", "true");
    undo.push(() => {
      link.setAttribute("href", href);
      link.removeAttribute("aria-disabled");
    });
  }
  const presses = "search input, search button, main nav button, article button[aria-pressed]";
  for (const press of host.querySelectorAll<HTMLButtonElement | HTMLInputElement>(presses)) {
    if (press.disabled) continue;
    press.disabled = true;
    undo.push(() => {
      press.disabled = false;
    });
  }
  const field = host.querySelector("search form > div");
  field?.setAttribute("data-disabled", "");
  undo.push(() => field?.removeAttribute("data-disabled"));
  return () => {
    for (const back of undo) back();
  };
}

/** The page's link a press is on, in the view the reader has just set, which the page's links take a moment later. */
export function linkNow(host: HTMLElement, at: Element, view: ListView): void {
  const link = at.closest<HTMLAnchorElement>("a");
  if (link?.matches(`main ${LINKS}`) && host.contains(link)) linkIn(host, view, [link]);
}

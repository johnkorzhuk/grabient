import { gradientCss } from "@grabient/engine/css.ts";
import { type Style, sizeParam } from "@grabient/engine/view.ts";
import { delocalizePath, localHref, splitLocale } from "@grabient/i18n";
import { paintCard } from "@grabient/ui/cardpaint.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import { unreachable } from "../../app/connection.ts";
import { type Drawn, hexesOf, type Own, readOwn } from "../../lib/palette.ts";
import { cardPicture, pictureCss } from "../../lib/picture.ts";
import { searchOf } from "../../lib/route.ts";
import { loadSoft, softNow } from "../../lib/soft-load.ts";
import { isSeed, seedAddress } from "../editor/address.ts";
import {
  cardPlays,
  drawnIn,
  inOrder,
  type ListView,
  lookEffect,
  lookFinish,
  type ViewDraft,
  viewParams
} from "../list/appearance.ts";
import { ownOf } from "./reading.ts";

/* What a still page needs of its markup: where a card's parts are, and the page taken into another view. */

/** A card's parts, as the server drew them. */
export interface CardParts {
  card: HTMLElement;
  /** the box the picture and its corners stand in */
  art: HTMLElement;
  picture: HTMLElement;
  own: Own;
}
/** The card an element stands in, or null outside one. */
export function cardOf(at: Element | null): CardParts | null {
  const card = at?.closest<HTMLElement>("article");
  const picture = card?.querySelector<HTMLElement>("[data-own]");
  const own = picture && ownOf(picture);
  return card && own ? { card, art: picture.parentElement!, picture, own } : null;
}
/** The effect a palette's save kept with it, in its own shape: what its card plays while the list draws every palette as
    saved. */
export const keptEffect = (own: Own) => (own.look ? lookEffect(own.seed, own.look) : null);
/** A palette in a view, with the soft and the grain its save kept, as its card draws and names it. */
export const shownIn = (own: Own, view: ListView): Drawn =>
  drawnIn(own, view, null, lookFinish(own.look));

/** Has a card that is alive ask what an open card says, its title and who brought it, as its component does as the focus
    comes into it: a finger had opened it already, and no picture plays for a finger. */
export const saysMore = (card: Element): void => {
  card.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
};

/* a picture is painted again only when it changes */
const painted = new WeakMap<HTMLElement, string>();

/** What a picture shows while the header's control sets the view: the draft, and the style a tile previews
    (gallery/drawing.ts picturedAs, whose module names palettes too, which no list's start carries). */
function pictured(
  own: Own,
  view: ListView,
  draft: ViewDraft | null,
  peek: Style | null,
  kept?: Pick<Drawn, "soft" | "grain">
): Drawn {
  const drawn = drawnIn(own, view, draft, kept, null);
  return peek ? { ...drawn, style: peek } : drawn;
}
/** The palette a feed's title shows in place of its words (gallery/ListHeading.tsx): the one searched by, as a small
    picture that leads to it, with neither soft nor grain. */
const searched = (host: ParentNode) => {
  const thumb = host.querySelector<HTMLElement>("[data-searched]");
  const own = readOwn(thumb?.dataset.searched);
  return thumb && own ? { thumb, own } : null;
};

/** Draws pictures of the page in a view of gradients: the ones on screen at once, the rest a dozen a turn once the frame
    that shows those has been drawn, and `done` once every one is. A palette whose save kept an effect plays it in one
    view and none in another, which its card's own component alone draws: it is handed to `wake` and stands as it is
    meanwhile. A card already alive follows the view by itself. Returns the way to stop the rest. */
export function paintIn(o: {
  host: HTMLElement;
  pictures: readonly HTMLElement[];
  view: ListView;
  draft: ViewDraft | null;
  peek: Style | null;
  wake: (card: CardParts) => void;
  done: () => void;
}): () => void {
  const { host, view, draft, peek } = o;
  /* pictures of a soft whose blur has not come: painted plain meanwhile, a soft page would turn plain and back */
  const waiting: HTMLElement[] = [];
  const draw = (pictures: readonly HTMLElement[]) => {
    for (const picture of pictures) {
      if (picture.closest("[data-alive]")) continue;
      const card = cardOf(picture);
      if (!card) continue;
      const { own } = card;
      if (keptEffect(own)) {
        o.wake(card);
        continue;
      }
      const drawn = pictured(own, view, draft, peek, lookFinish(own.look));
      if (drawn.soft && !softNow()) {
        waiting.push(picture);
        continue;
      }
      const { grain, ...paint } = cardPicture(drawn);
      const art = pictureCss(paint, drawn.angle);
      const said = `${art} ${grain?.opacity ?? 0}`;
      if (painted.get(picture) === said) continue;
      painted.set(picture, said);
      paintCard(picture, art, grain);
    }
  };
  const near: HTMLElement[] = [];
  const far: HTMLElement[] = [];
  for (const picture of o.pictures) {
    const { top, bottom } = picture.getBoundingClientRect();
    (bottom > -100 && top < innerHeight + 100 ? near : far).push(picture);
  }
  const title = searched(host);
  if (title) {
    const drawn = pictured(title.own, view, draft, peek);
    title.thumb.style.background = gradientCss(hexesOf(drawn), drawn.style, drawn.angle);
  }
  draw(near);
  let stopped = false;
  let turn: () => void;
  const rest = () => {
    draw(far.splice(0, 12));
    if (far.length) {
      turn = inTurn(rest, true);
      return;
    }
    if (!waiting.length) return o.done();
    const soft = waiting.splice(0);
    void loadSoft().then(
      () => {
        if (stopped) return;
        far.push(...soft);
        rest();
      },
      () => {}
    );
  };
  turn = inTurn(rest, true);
  return () => {
    stopped = true;
    turn();
  };
}

const LINKS = 'a[href^="/"]';
/** A palette's page as its card in this view leads there: with the effect the card plays, the list's or its own as its
    save kept it (gallery/drawing.ts paletteHref). */
const paletteLink = (own: Own, view: ListView): string =>
  localHref(
    seedAddress({
      seed: own.seed,
      view: { ...shownIn(own, view), size: view.size },
      effect: cardPlays(view, own.seed, keptEffect(own))
    })
  );
/** The palettes a collection's strips of colors are of, in their order, which is the cards' (collections/Colors.tsx). */
export const stripsOf = (host: ParentNode) =>
  host.querySelector<HTMLElement>('[data-strips="palettes"]');
/** The palette a strip in the list of a collection's colors is of, by its place. */
function stripOwn(host: HTMLElement, link: Element): Own | null {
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

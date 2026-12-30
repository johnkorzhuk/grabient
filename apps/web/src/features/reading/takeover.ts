import type { Effect } from "@grabient/engine/effect.ts";
import { openCorners } from "@grabient/ui/corners.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import type { AnyRouter } from "@tanstack/solid-router";
import type { Own } from "../../lib/palette.ts";
import {
  cardEffect,
  cardPlays,
  drafted,
  drawnIn,
  effectsReady,
  type ListView,
  readListView,
  type ViewDraft,
  viewToCome
} from "../list/appearance.ts";
import { FIELD, noteSearched } from "./frame.ts";
import { loadStills } from "./parts.ts";
import { sameControl } from "./press.ts";
import { ownOf, picturesIn, placeOf } from "./reading.ts";
import { type CardParts, cardOf, keptEffect, saysMore } from "./still.ts";

/* What the page's own components take over from the still page as they take its place (page.tsx), and the page's cards
   where theirs do. It comes with the components' code. */

/* the still a palette's card shows in a view, where it plays an effect */
function stillOf(
  own: Own,
  view: ListView,
  seen: boolean,
  draft: ViewDraft | null = null,
  peeked: Effect | null = null
) {
  const plays = peeked ?? drafted(view, draft).effect;
  const fx = plays
    ? cardEffect(plays, own.seed)
    : cardPlays(drafted(view, draft), own.seed, keptEffect(own));
  const { angle } = drawnIn(own, view, draft, undefined, peeked ?? undefined);
  return fx ? [{ seed: own.seed, plays: fx, angle, seen }] : [];
}

/** Draws the effects' stills that the components of the cards in the window and just past it will show: told by name,
    each is on its card from the first frame. */
export async function readyAhead(
  host: HTMLElement,
  view: ListView,
  draft: ViewDraft | null,
  peeked: Effect | null
): Promise<void> {
  const cards = picturesIn(host).flatMap(picture => {
    const { width, top, bottom } = picture.getBoundingClientRect();
    const near = width && bottom > -innerHeight / 2 && top < 1.5 * innerHeight;
    const own = near ? ownOf(picture) : null;
    // a phone's first card stands just under the window's edge, and a finger has it there in a moment
    const seen = bottom > 0 && top < 1.25 * innerHeight;
    return own ? stillOf(own, view, seen, draft, peeked) : [];
  });
  if (cards.length) await (await loadStills()).readyStills(cards);
}

/** Every card by its own component, which draws any view from what its card says and asks for nothing: done once the
    ones on screen stand, the rest a few a turn. It is what a page has whose own reads fail. */
export async function wakeCards(
  host: HTMLElement,
  wake: (card: CardParts) => Promise<unknown>
): Promise<void> {
  const cards = picturesIn(host).flatMap(picture => cardOf(picture) ?? []);
  const seen = ({ art }: CardParts) => {
    const { top, bottom } = art.getBoundingClientRect();
    return bottom > 0 && top < innerHeight;
  };
  const rest = cards.filter(card => !seen(card));
  await Promise.all(cards.filter(seen).map(wake));
  const more = () => {
    for (const card of rest.splice(0, 4)) void wake(card).catch(() => {});
    if (rest.length && host.isConnected) inTurn(more, true);
  };
  inTurn(more, true);
}

/* The cards in the window as the reader left each page, by its entry of the history. A page of components draws its
   cards' stills as they stand, some of them a frame or more later, and the effect it plays may have been chosen since. */
const left = new Map<string, Own[]>();
const LEFT_KEPT = 24;
let noting = false;
function noteLeft(router: AnyRouter): void {
  if (noting) return;
  noting = true;
  router.subscribe("onBeforeLoad", ({ fromLocation, toLocation }) => {
    const entry = fromLocation?.state.__TSR_key;
    if (!entry) return;
    /* a search of the same list leaves its reader in the field, which a page of components does not hand on to a page
       the server drew by itself */
    const field = document.activeElement;
    if (
      field instanceof HTMLInputElement &&
      field.matches(FIELD) &&
      fromLocation.pathname === toLocation.pathname &&
      placeOf(fromLocation) !== placeOf(toLocation)
    )
      noteSearched(field, field.value, toLocation.href);
    left.set(
      entry,
      picturesIn(document).flatMap(picture => {
        const { width, top, bottom } = picture.getBoundingClientRect();
        return width && bottom > 0 && top < innerHeight ? (ownOf(picture) ?? []) : [];
      })
    );
    if (left.size > LEFT_KEPT) left.delete(left.keys().next().value!);
  });
}
/** How long a page returned to waits for them at most. */
const LEFT_MS = 300;
/** Done once a page of components can stand at an address, in the entry of the history the reader reaches it by. It
    draws the view it is about to take, which plays an effect chosen since where they return to it: what draws that has
    come, and the stills of the cards they left it on. */
export async function readyAgain(entry: string, search: Record<string, unknown>): Promise<void> {
  const view = viewToCome(readListView(search));
  await effectsReady(view);
  const cards = (left.get(entry) ?? []).flatMap(own => stillOf(own, view, true));
  if (!cards.length) return;
  const { readyStills } = await loadStills();
  await Promise.race([readyStills(cards), new Promise(late => setTimeout(late, LEFT_MS))]);
}

/** How many frames the focus waits for its place on the page's own components. */
const LAND_TRIES = 40;

/** What the reader has done on the page by now: their depth, the focus, the words they typed that the address does not
    search (`asked`), the card they opened, the menu of languages, and how far on the row of tags stands. Returns what
    does it on the components in its place. */
export function carry(host: HTMLElement, asked: string, router: AnyRouter): () => void {
  noteLeft(router);
  const TAGS = '[data-tags] [role="toolbar"]';
  const depth = scrollY;
  const at = document.activeElement;
  const held =
    at?.id === "main"
      ? () => document.getElementById("main")
      : at && host.contains(at)
        ? sameControl(host, at)
        : null;
  const open = cardOf(host.querySelector("article [data-open]"))?.own.seed;
  const typed = host.querySelector<HTMLInputElement>(FIELD)?.value;
  const along = host.querySelector(TAGS)?.scrollLeft;
  const languages = host.querySelector('[data-languages] button[aria-expanded="true"]');
  const list = languages && sameControl(host, languages);
  return () => {
    if (scrollY !== depth) scrollTo({ top: depth, behavior: "instant" });
    const field = typed && typed !== asked && document.querySelector<HTMLInputElement>(FIELD);
    if (field) {
      field.value = typed;
      field.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }
    const picture =
      open && document.querySelector(`main article [data-own^="${CSS.escape(open)} "]`);
    if (picture && !picture.closest("[data-open]")) {
      openCorners(picture.parentElement!);
      saysMore(picture.closest("article")!);
    }
    if (along) document.querySelector(TAGS)?.scrollTo({ left: along, behavior: "instant" });
    // a menu's own words take the focus once it is open
    list?.(document)?.click();
    /* what had it may be drawn a few frames later: a collection of a list once the window is measured, a code of a
       collection's colors once they are written */
    const land = (tries: number) => {
      const next = held?.(document);
      if (next) next.focus({ preventScroll: true });
      else if (held && tries && document.activeElement === document.body)
        requestAnimationFrame(() => land(tries - 1));
    };
    if (list) queueMicrotask(() => land(LAND_TRIES));
    else land(LAND_TRIES);
  };
}

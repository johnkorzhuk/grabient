import { openCorners } from "@grabient/ui/corners.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import type { AnyRouter } from "@tanstack/solid-router";
import { FIELD, noteSearched } from "./frame.ts";
import { sameControl } from "./press.ts";
import { picturesIn, placeOf } from "./reading.ts";
import { type CardParts, cardOf, saysMore } from "./still.ts";

/* What the page's own components take over from the still page as they take its place (page.tsx), and the page's cards
   where theirs do. It comes with the components' code. */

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

let noting = false;
/* A search of the same list leaves its reader in the field, which a page of components does not hand on to a page the
   server drew by itself: noted as they leave it. */
function noteField(router: AnyRouter): void {
  if (noting) return;
  noting = true;
  router.subscribe("onBeforeLoad", ({ fromLocation, toLocation }) => {
    const field = document.activeElement;
    if (
      fromLocation &&
      field instanceof HTMLInputElement &&
      field.matches(FIELD) &&
      fromLocation.pathname === toLocation.pathname &&
      placeOf(fromLocation) !== placeOf(toLocation)
    )
      noteSearched(field, field.value, toLocation.href);
  });
}

/** How many frames the focus waits for its place on the page's own components. */
const LAND_TRIES = 40;

/** What the reader has done on the page by now: their depth, the focus, the words they typed that the address does not
    search (`asked`), the card they opened, the menu of languages, and how far on the row of tags stands. Returns what
    does it on the components in its place. */
export function carry(host: HTMLElement, asked: string, router: AnyRouter): () => void {
  noteField(router);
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

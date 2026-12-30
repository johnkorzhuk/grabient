import { onSettled } from "solid-js";
import { ownOf, picturesIn } from "./reading.ts";
import { cardOf } from "./still.ts";

/* A press on a still page, made again on the component that takes the place of what was pressed. */

/** A control's place among its kind, so the same control is found once other markup stands in its place. A count in its
    name may have moved on, so names are held to each other without their numbers. One on a card is that card's: the
    page's components draw the cards near the window alone, among which its place on the page would be another card's. */
export function sameControl(
  from: ParentNode,
  control: Element
): (to: ParentNode) => HTMLElement | null {
  const tag = control.localName;
  const nameOf = (el: Element) =>
    (el.getAttribute("aria-label") ?? `text ${el.textContent}`).replace(/\d+/g, "");
  const name = nameOf(control);
  const alike = (within: ParentNode) =>
    [...within.querySelectorAll<HTMLElement>(tag)].filter(el => nameOf(el) === name);
  const card = cardOf(control);
  const within = card && card.card !== from ? card : null;
  const groupOf = (el: Element) => el.closest<HTMLElement>("[data-group]")?.dataset.group;
  const group = groupOf(control);
  const at = alike(within?.card ?? from).indexOf(control as HTMLElement);
  return to => {
    const there = within
      ? picturesIn(to)
          .find(picture => ownOf(picture)?.seed === within.own.seed && groupOf(picture) === group)
          ?.closest("article")
      : to;
    return (there && alike(there)[at]) ?? null;
  };
}
/** A press made again on the control that stands in the pressed one's place, where that still says what it said. One an
    account turned meanwhile, the heart of a palette it likes already, has what the press asked for. */
export function pressAgain(from: ParentNode, control: Element): (to: ParentNode) => void {
  const same = sameControl(from, control);
  const said = control.getAttribute("aria-pressed");
  return to => {
    const next = same(to);
    if (next?.getAttribute("aria-pressed") === said) next.click();
  };
}

/** Whether a press on the page is under way, by a pointer or the space bar. A press that starts on one element and ends
    on another is no click, so nothing under it is changed for its component before it has ended. One that opens the
    browser's menu is none, or has ended there: its release may never reach the page. */
export function createPress(host: HTMLElement) {
  let down = false;
  const waiting = new Set<() => void>();
  const start = (e: Event) => {
    if (!host.contains(e.target as Node)) return;
    if (e instanceof KeyboardEvent ? e.key === " " : (e as PointerEvent).button !== 2) down = true;
  };
  // once the click that ends the press has been answered
  const end = () => {
    if (!down) return;
    setTimeout(() => {
      down = false;
      for (const go of waiting) go();
      waiting.clear();
    });
  };
  onSettled(() => {
    const stop = new AbortController();
    const on = { signal: stop.signal, capture: true, passive: true };
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, start, on);
    for (const type of ["pointerup", "pointercancel", "contextmenu", "dragend", "keyup", "blur"])
      addEventListener(type, end, on);
    return () => stop.abort();
  });
  return {
    /** resolves once no press is under way */
    ended: () => (down ? new Promise<void>(go => waiting.add(go)) : Promise.resolve())
  };
}

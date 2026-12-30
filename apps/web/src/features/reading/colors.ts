import { COLOR_KINDS, type ColorKind, colorCode } from "@grabient/engine/css.ts";
import { codeFormat, setColorFormat } from "../../lib/color-format.ts";
import {
  codesIn,
  copyNamed,
  holdStrip,
  pressStrip,
  spellStrips,
  walkStrips
} from "../collections/strips.ts";

/* The colors a still page writes as codes: a collection's strips under its cards (collections/Colors.tsx), the control
   that says how they are written, and the one code of a page about one color, by its heading (ui/ColorCodes.tsx). A press
   copies a code, the arrows walk the strips and the control's choices, and a change of spelling writes every code anew,
   all of it on the markup the server sent. */

const STRIPS = "[data-strips]";
const CODE = "button[data-code]";
const radiosOf = (group: Element) => [...group.querySelectorAll<HTMLElement>('[role="radio"]')];

/** Whether a control is one of these, which answers for itself. */
export const inColors = (control: Element): boolean =>
  control.closest(`${STRIPS}, [data-format], ${CODE}`) !== null;

/** Hears the presses, the keys and the focus of a page's colors. Returns the way out. */
export function liveColors(host: HTMLElement): () => void {
  const stop = new AbortController();
  const on = { signal: stop.signal };
  for (const list of host.querySelectorAll<HTMLElement>(STRIPS)) {
    list.addEventListener("click", e => void pressStrip(e), on);
    list.addEventListener("keydown", walkStrips, on);
    list.addEventListener("focusin", holdStrip, on);
  }
  for (const code of host.querySelectorAll<HTMLElement>(CODE))
    code.addEventListener("click", e => void pressStrip(e), on);
  const group = host.querySelector<HTMLElement>('[data-format] [role="radiogroup"]');
  const choose = (at: number) => setColorFormat(COLOR_KINDS[at]![0]);
  group?.addEventListener(
    "click",
    e => {
      const at = radiosOf(group).indexOf((e.target as Element).closest<HTMLElement>("button")!);
      if (at >= 0) choose(at);
    },
    on
  );
  /* the arrows, as the control's own component has them (ui/Segmented.tsx) */
  group?.addEventListener(
    "keydown",
    e => {
      const right = getComputedStyle(group).direction === "rtl" ? -1 : 1;
      const step = { ArrowRight: right, ArrowLeft: -right, ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const all = radiosOf(group);
      const now = COLOR_KINDS.findIndex(([kind]) => kind === codeFormat());
      const next = (now + step + all.length) % all.length;
      choose(next);
      all[next]!.focus();
    },
    on
  );
  return () => stop.abort();
}

/** Writes a page's codes in a spelling, the ones on screen at once, where they stand in another. Returns the way to let
    the rest be. */
export function spellIn(host: HTMLElement, kind: ColorKind): (() => void) | undefined {
  const written = host.querySelector<HTMLElement>("[data-as]");
  if (!written || written.dataset.as === kind) return;
  for (const at of host.querySelectorAll<HTMLElement>("[data-as]")) at.dataset.as = kind;
  const named = copyNamed();
  for (const button of host.querySelectorAll<HTMLElement>(CODE)) {
    const code = colorCode(kind, button.style.getPropertyValue("--c").trim());
    button.firstElementChild!.textContent = code;
    button.setAttribute("aria-label", named(code));
  }
  const heading = host.querySelector("#collection-codes");
  if (heading) heading.textContent = codesIn(kind);
  for (const [at, radio] of [...host.querySelectorAll("[data-format]")]
    .flatMap(radiosOf)
    .entries()) {
    const chosen = COLOR_KINDS[at]?.[0] === kind;
    radio.setAttribute("aria-checked", String(chosen));
    radio.tabIndex = chosen ? 0 : -1;
  }
  const rest = [...host.querySelectorAll<HTMLElement>(STRIPS)].map(list => spellStrips(list, kind));
  return () => {
    for (const leave of rest) leave();
  };
}

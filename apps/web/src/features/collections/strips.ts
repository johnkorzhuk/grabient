import { COLOR_KINDS, type ColorKind, colorCode } from "@grabient/engine/css.ts";
import { t } from "@grabient/i18n";
import { announce } from "@grabient/ui/announce.ts";
import { copyText } from "@grabient/ui/copy.ts";
import { inTurn } from "@grabient/ui/turns.ts";

/* What a list of strips answers (strips-draw.ts writes them): a press copies a bar's code, the arrows walk the bars, and
   a change of spelling writes every code anew. All of it is read off the bars themselves, whoever drew them, so a page
   as the server sent it answers with nothing worked out. */

/** What the palettes' list is headed: the codes a search asks for as the server writes them, and else the spelling the
    reader chose, by its own name in every language. */
export function codesIn(kind: ColorKind): string {
  if (kind === "hex") return t("Hex codes");
  return t("{format} codes", { format: COLOR_KINDS.find(([k]) => k === kind)![1] });
}

/** What a press on a code is called: a list of hundreds says it once in the reader's language, the code's place left
    open. */
export function copyNamed(): (code: string) => string {
  const [before, after] = t("Copy {hex}", { hex: "\u0001" }).split("\u0001");
  return code => before + code + after;
}

const BAR = "button";
const barsIn = (within?: Element | null) => [...(within?.querySelectorAll<HTMLElement>(BAR) ?? [])];
const barOf = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>(BAR);

/** How many strips are written anew at a time once the ones on screen are. */
const SOME = 8;
/** Every code of a list in another spelling, its bars as they stand: the strips on screen at once, so a press on the
    control shows in the next frame however long the list is, and the rest once it has, a few at a time; all of them at
    once as the page takes over the server's hex for a reader who chose another (color-format.ts), before a code is seen.
    Each code's text is changed, never replaced: a node put in for each would have the browser look the whole page over
    once a code, for the rules that ask what it holds. Returns the way to let the rest be. */
export function spellStrips(list: HTMLElement, kind: ColorKind): () => void {
  const named = copyNamed();
  const spell = (strip: Element) => {
    /* the size the longest spelling is set in is each strip's own, so a press sets the ones on screen alone */
    strip.toggleAttribute("data-long", kind === "oklch");
    for (const bar of barsIn(strip)) {
      const code = colorCode(kind, bar.style.getPropertyValue("--c").trim());
      (bar.firstElementChild!.firstChild as Text).data = code;
      bar.setAttribute("aria-label", named(code));
    }
  };
  const rest: Element[] = [];
  /* where each stands is read before any is written, which would have it worked out again for the next */
  const taking = !!document.documentElement.dataset.colors;
  const seen = [...list.children].filter(strip => {
    const { top, bottom } = strip.getBoundingClientRect();
    return taking || (bottom > 0 && top < innerHeight) || !rest.push(strip);
  });
  seen.forEach(spell);
  const more = () => {
    rest.splice(0, SOME).forEach(spell);
    if (rest.length) inTurn(more, true);
  };
  return inTurn(more, true);
}

/** How long a copied code says so. */
const SAID_MS = 1100;
const said = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
/** A press on a bar copies its code as it is written, which says Copied in its own place for a moment. */
export async function pressStrip(e: Event): Promise<void> {
  const bar = barOf(e);
  if (!bar) return;
  if (!(await copyText(bar.textContent!))) {
    announce(t("Couldn't copy. Select the text and copy it."));
    return;
  }
  announce(t("Copied"));
  bar.dataset.said = t("Copied");
  clearTimeout(said.get(bar));
  said.set(
    bar,
    setTimeout(() => {
      delete bar.dataset.said;
    }, SAID_MS)
  );
}

/** One Tab stop however many bars, on the bar focused last. */
export function holdStrip(e: Event): void {
  const bar = barOf(e);
  const list = bar?.closest("ol");
  if (!bar || !list) return;
  for (const other of list.querySelectorAll<HTMLElement>(`${BAR}[tabindex="0"]`))
    other.tabIndex = -1;
  bar.tabIndex = 0;
}

/** The arrows walk the bars: along a strip, on to the next past its end, and across to the strip beside it at the same
    place, Home and End to the ends. A strip stands up, but for a ramp, which lies left to right in every language. A
    key held with Alt, Ctrl or the command key is the browser's own. */
export function walkStrips(e: KeyboardEvent): void {
  const bar = barOf(e);
  if (!bar || e.altKey || e.ctrlKey || e.metaKey) return;
  const strip = bar.closest("li")!;
  const all = barsIn(strip.parentElement);
  const step = (by: number) => () => all[all.indexOf(bar) + by];
  const beside = (other: Element | null) => () => {
    const bars = barsIn(other);
    return bars[Math.min(barsIn(strip).indexOf(bar), bars.length - 1)];
  };
  const [before, after] = [beside(strip.previousElementSibling), beside(strip.nextElementSibling)];
  const lies = getComputedStyle(bar.parentElement!).flexDirection === "row";
  /* in a right-to-left page the next strip stands at the left */
  const rtl = getComputedStyle(strip).direction === "rtl";
  const ways: Record<string, () => HTMLElement | undefined> = {
    ArrowDown: lies ? after : step(1),
    ArrowUp: lies ? before : step(-1),
    ArrowRight: lies ? step(1) : rtl ? before : after,
    ArrowLeft: lies ? step(-1) : rtl ? after : before,
    Home: () => all[0],
    End: () => all.at(-1)
  };
  if (!Object.hasOwn(ways, e.key)) return;
  e.preventDefault();
  ways[e.key]!()?.focus();
}

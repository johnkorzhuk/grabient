import { canonical, encodePalette } from "@grabient/engine";
import { anchorsFromHexes } from "@grabient/engine/spec.ts";
import { DEFAULT_ANGLE, DEFAULT_STEPS, DEFAULT_STYLE } from "@grabient/engine/view.ts";
import { isServer } from "@solidjs/web";
import { createEffect, isHydrating, onSettled } from "solid-js";
import { rewriteQuietly } from "../../app/navigation.ts";
import { NO_LOCKS, readSeedPage, type SeedPage, seedAddress } from "../editor/address.ts";
import { createPaletteEditor } from "../editor/editor.ts";
import { stepsHolding, withColor, withOneMore, without } from "./colors.ts";
import { FIRST } from "./starts.ts";

/* The generator's gradient: the editor's own state over a palette that is no page's, with an undo of its own, worked as
   a list of colors. The page's address stays the generator's, so a link to it or a bookmark opens it fresh; the gradient
   is kept by the page's history entry, so a reload, and Back from the editor or a collection, find it as it was left. */

const first = canonical(anchorsFromHexes(FIRST)!);
const FRESH: SeedPage = {
  seed: encodePalette(first),
  palette: first,
  view: { style: DEFAULT_STYLE, steps: DEFAULT_STEPS, angle: DEFAULT_ANGLE, size: null },
  locks: NO_LOCKS,
  selection: false
};

interface Kept {
  page: SeedPage;
  edits: unknown;
}
/** What this entry kept, or null. Stored browser data is untrusted: an address no palette has is nothing kept. */
function keptNow(): Kept | null {
  if (isServer) return null;
  const kept = (history.state as { gradient?: { at?: unknown; edits?: unknown } } | null)?.gradient;
  if (typeof kept?.at !== "string") return null;
  const [path = "", query = ""] = kept.at.split("?");
  const page = readSeedPage(path.slice(1), new URLSearchParams(query));
  return page && { page, edits: kept.edits };
}

/** The entry is written at most this often, the first change of a run at once and the last always: Safari refuses a page
    more than a hundred writes in 30 s, and a page left keeps nothing written as it goes. */
const WRITE_MS = 350;

export function createGenerator() {
  /* the server drew the page fresh: a gradient kept across a reload takes its place once the page stands */
  const late = isServer || isHydrating();
  const back = late ? null : keptNow();
  const e = createPaletteEditor(
    back?.page ?? FRESH,
    back ? { edits: back.edits } : undefined,
    true,
    false,
    stepsHolding
  );
  const address = () =>
    seedAddress({ seed: e.seed(), view: { style: e.style(), steps: e.steps(), angle: e.angle() } });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: string | null = null;
  let lastAt = 0;
  const keep = () => {
    clearTimeout(timer);
    timer = undefined;
    if (waiting === null) return;
    rewriteQuietly(location.href, {
      ...history.state,
      gradient: { at: waiting, edits: e.entry().edits }
    });
    waiting = null;
    lastAt = Date.now();
  };
  let shown: string | undefined;
  createEffect(address, now => {
    /* what the page opened with is kept already, or is what it opens with */
    if (shown !== undefined && now !== shown) {
      waiting = now;
      timer ??= setTimeout(keep, Math.max(0, WRITE_MS - (Date.now() - lastAt)));
    }
    shown = now;
  });
  onSettled(() => {
    const kept = late ? keptNow() : null;
    if (kept) e.arrive(kept.page, { edits: kept.edits });
    /* a press on a link leaves this entry: what waits is its own to keep first */
    const leaving = (event: Event) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) keep();
    };
    addEventListener("click", leaving, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("click", leaving, true);
    };
  });

  return {
    ...e,
    address,
    /** the steps, at a count that holds each color: one more or one fewer than now, as a key asks, is the next there is */
    setSteps(n: number) {
      const [now, K] = [e.steps(), e.K()];
      const asked = Math.abs(n - now) === 1 ? now + (n - now) * (K - 1) : n;
      e.setSteps(stepsHolding(now, K, K, asked));
    },
    /** a color set: typed, a step of its own; as the picker moves, part of its gesture */
    setColor(i: number, hex: string, alone = true): boolean {
      const next = withColor(e.palette(), i, hex);
      if (next) e.set(next, alone);
      return !!next;
    },
    addColor() {
      const next = withOneMore(e.palette());
      if (next) e.set(next);
    },
    removeColor(i: number) {
      const next = without(e.palette(), i);
      if (next) e.set(next);
    },
    /** colors read elsewhere, in their order: a picture's */
    setColors(hexes: readonly string[]): boolean {
      const next = anchorsFromHexes(hexes);
      if (next) e.set(next);
      return !!next;
    },
    /** a gradient put in as it is drawn, one step of the undo */
    startFrom: (page: Pick<SeedPage, "palette" | "view">) => e.set(page.palette, true, page.view)
  };
}
export type Generator = ReturnType<typeof createGenerator>;

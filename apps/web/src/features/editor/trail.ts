import { inTurn } from "@grabient/ui/turns.ts";
import { createEffect, createMemo, createSignal, onCleanup, onSettled, untrack } from "solid-js";
import { type EditorState, type PaletteEditor, readersOf } from "./editor.ts";

/* The palette, its look and what is held have one home, the page's editor (editor.ts), which its address and its
   history entry write down (history.ts). What answers a press reads that home itself, so what the press changes is in
   the next frame wherever its reader looks for it. Everything else reads the same through a trail: it takes the change
   in a turn of its own once that frame is out (turns.ts), so a press pays for what answers it and nothing else. That is
   a part out of the window, and in it the sheet, which tells of the palette and holds none of what edits it. A trail is
   never written: what a part writes goes to the home, and a part that comes into the window is up to date by then. */

/* every part of the state by its name: one left out here is a type error, never a part that says nothing */
const PARTS = Object.keys({
  palette: 0,
  seed: 0,
  steps: 0,
  style: 0,
  angleSet: 0,
  soft: 0,
  grain: 0,
  opened: 0,
  plays: 0,
  ways: 0,
  known: 0,
  locks: 0,
  held: 0,
  reading: 0,
  stops: 0,
  keyframes: 0,
  shownPalette: 0,
  shownStyle: 0,
  shownEffect: 0,
  shownStops: 0,
  shownKeyframes: 0
} satisfies Record<keyof EditorState, 0>) as (keyof EditorState)[];
type Values = { [Part in keyof EditorState]: ReturnType<EditorState[Part]> };

const valuesOf = (e: EditorState) =>
  Object.fromEntries(PARTS.map(part => [part, e[part]()])) as unknown as Values;

/** The editor as a part reads it: its home's own while `answers` says so, else what it was told in its last turn,
    ahead of the parts out of the window where it is in it (`inSight`). */
export function trail(
  e: PaletteEditor,
  answers: () => boolean,
  inSight: () => boolean = () => false
): PaletteEditor {
  /* none until a turn has come since the part last read its home: it stands as it was then */
  const [kept, keep] = createSignal<Values | null>(null);
  let latest: Values | null = null;
  const follow = () => {
    if (latest) keep(latest);
  };
  createEffect(
    () => (answers() ? null : valuesOf(e)),
    values => {
      latest = values;
      if (values) inTurn(follow, untrack(inSight));
      else keep(null);
    }
  );
  onCleanup(() => {
    latest = null;
  });
  const state = Object.fromEntries(
    PARTS.map(part => [
      part,
      createMemo((was: unknown) => {
        if (answers()) return e[part]();
        const told = kept();
        return told ? told[part] : was === undefined ? untrack(() => e[part]()) : was;
      })
    ])
  ) as unknown as EditorState;
  const readers = readersOf(state);
  /* what plays is the trail's to say, and what a choice does stays the home's */
  return { ...e, ...readers, effects: { ...e.effects, ...readers.effects } };
}

/** Whether an element is in the window: true until it is known, so what a page opens on is never behind. */
export function createNear(el: () => Element | undefined): () => boolean {
  const [near, setNear] = createSignal(true);
  onSettled(() => {
    const at = el();
    if (!at) return;
    const seen = new IntersectionObserver(entries =>
      setNear(entries[entries.length - 1].isIntersecting)
    );
    seen.observe(at);
    return () => seen.disconnect();
  });
  return near;
}

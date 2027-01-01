import { keepKeyboard } from "@grabient/ui/dismiss.ts";
import { keyRow } from "@grabient/ui/keymap.ts";
import { type Binding, keyPress, rowKeys, showKey } from "@grabient/ui/keys.ts";
import { copyAddress } from "../../app/keys.ts";
import type { PaletteEditor } from "./editor.ts";
import type { PaletteSave } from "./save.ts";

/* The editor's keys, beside the ones every page has. Each names its row of the key map, so a key the reader changed on
   the Shortcuts page applies here and the ? list shows it. Typing is never taken: that is the dispatcher's rule. */

/* a keyframe's chip among the side's, or the one its Tab stops on */
const chip = (i: number) =>
  document.querySelector<HTMLElement>(`aside [role="listbox"] [data-i="${i}"]`) ??
  document.querySelector<HTMLElement>('aside [role="listbox"] [tabindex="0"]');

const row = (id: string) => {
  const found = keyRow(id);
  if (!found) throw new Error(`No key map row ${id}`);
  return found;
};

/** A key of the map as this reader's keyboard shows it (⌘ Z on a Mac, Ctrl+Z elsewhere), changed or not: for a tip. */
export const keyOf = (id: string, i = 0): string => {
  const key = rowKeys(row(id))[i];
  return key ? showKey(key) : "";
};

let drawing = false;
/** A held key repeats faster than a page can draw what each press makes, and every repeat it cannot draw waits behind
    the last: its repeats change the palette at most once a drawn frame, so each change is seen and none queues. The
    editor's keys and a palette's examples' alike. */
export const onceAFrame =
  (run: Binding["run"]): Binding["run"] =>
  i => {
    if (keyPress()?.repeat) {
      if (drawing) return;
      drawing = true;
      // the frame after the next has drawn this change
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          drawing = false;
        })
      );
    }
    run(i);
  };

const binding = (id: string, run: Binding["run"], when: () => boolean): Binding => {
  const r = row(id);
  return { id, key: r.keys, label: r.label, scope: r.scope, run, when };
};

/** The keys that change a palette and how it is drawn, wherever one is made: the editor's and the gradient
    generator's. */
export const paletteBindings = (e: PaletteEditor, live: () => boolean = () => true) =>
  [
    binding(
      "random",
      onceAFrame(() => e.random()),
      live
    ),
    binding(
      "invert",
      onceAFrame(() => e.invert()),
      live
    ),
    binding(
      "reverse",
      onceAFrame(() => e.reverse()),
      live
    ),
    binding(
      "stops",
      onceAFrame(i => e.setSteps(e.steps() + (i ? 1 : -1))),
      live
    ),
    binding(
      "rotate",
      onceAFrame(i => e.setAngle((e.angle() + (i ? 15 : 345)) % 360)),
      live
    ),
    /* the palette's own undo, never the browser's Back */
    binding("undo", i => (i === 0 ? e.undo() : e.redo()), live)
  ] as const;

/** The editor's bindings. `live` says whether they apply at all: while the selection has the stage there is no
    palette to edit, so none does, the undo included. */
export function editorBindings(
  e: PaletteEditor,
  o: { live: () => boolean; togglePanel: () => void; save: PaletteSave; settle: () => void }
): Binding[] {
  const bind = (id: string, run: Binding["run"], when?: () => boolean): Binding =>
    binding(id, run, () => o.live() && (when?.() ?? true));
  const held = () => e.held().length > 0;
  const [random, invert, reverse, stops, rotate, undo] = paletteBindings(e, o.live);
  return [
    /* the address as the last edit leaves it, whose write may still be waiting its turn */
    bind("copyUrl", () => {
      o.settle();
      copyAddress();
    }),
    random,
    invert,
    reverse,
    /* the panel key of canvas tools: the picture and the sheet take the page's width */
    bind("panel", o.togglePanel),
    /* over a row of keyframes, select all means those, never the page's text */
    bind("selectAll", () => e.holdAll()),
    /* with nothing held the keys do nothing: taking away a keyframe no one picked would surprise. The keyboard on what
       goes with the keyframes or with their hold moves to the chips, on the keyframe the numbers read */
    bind(
      "remove",
      () =>
        keepKeyboard(
          () => e.removeKeyframes(),
          () => chip(e.lead())
        ),
      held
    ),
    /* with nothing held Escape is not the editor's, so whatever else is open takes it */
    bind(
      "letGo",
      () => {
        const at = e.lead();
        keepKeyboard(
          () => e.letGo(),
          () => chip(at)
        );
      },
      held
    ),
    stops,
    rotate,
    /* it walks the edits with the page's steps and stays here */
    undo,
    /* an admin's Save, as the press under the edits does; anyone else's Mod+S stays the browser's */
    bind("save", () => void o.save.save(), o.save.admin)
  ];
}

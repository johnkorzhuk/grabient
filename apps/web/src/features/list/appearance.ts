import { decodePalette } from "@grabient/engine/codec.ts";
import {
  blobShapeOf,
  EFFECT_KINDS,
  type Effect,
  effectAutoAngle,
  effectFinish,
  effectParts,
  parseEffect
} from "@grabient/engine/effect.ts";
import {
  DEFAULT_ANGLE,
  DEFAULT_STEPS,
  DEFAULT_STYLE,
  effectiveView,
  finishOf,
  GRAIN_MAX,
  isStyle,
  parseSize,
  parseView,
  type SizeChoice,
  SOFT_MAX,
  STEPS_MAX,
  STEPS_MIN,
  type Style,
  type StyleChoice,
  sizeParam
} from "@grabient/engine/view.ts";
import { isServer } from "@solidjs/web";
import { type Accessor, createContext, createSignal, onCleanup } from "solid-js";
import type { Drawn } from "../../lib/palette.ts";
import { finishReady, loadSoft } from "../../lib/soft-load.ts";
import { seedAddress } from "../editor/address.ts";

/* The view a list draws its palettes in: style, steps and angle for every palette at once, each set or left to every
   palette's own (auto, As saved), the size a palette takes into the editor and the selection's files, and an effect
   every card plays in its gradient's place. It is the list's address (?style=…&steps=…&angle=…&size=…, or with an
   effect ?style=glass&angle=…&size=… or ?style=blob&size=…, which has no angle and no soft, and how it plays and
   looks, as a palette's address writes them, the sandstone's steps and the dimple's zoom among them, but the shape
   and the aurora's range, its path and its color, which are the editor's alone), so a change
   replaces the entry and Back leaves the page, and the tab remembers it for the next page that draws palettes, the
   editor's new palettes and the wordmark's way home.

   While a part of it is being set, or a style or an effect was just chosen, the pictures draw it at once (the draft)
   and the route takes it once the change rests, or the choice is drawn; a tile the pointer rests on previews its style
   or its effect on every card (the peeks). The frame holds them, since the control that sets them stands in the header
   and the cards that draw them in the page. */

export interface ListView {
  style: StyleChoice;
  steps: number | "auto";
  angle: number | "auto";
  /** the soft and the grain every palette is drawn with, 1 to 100, 0 for none: no palette has its own, so none is
      every palette as saved (engine/soft.ts, grain.ts). The soft is none while the blob plays */
  soft: number;
  grain: number;
  size: SizeChoice | null;
  /** the effect every card plays over its gradient, which the names, the likes, the selection and the files keep: how
      it plays, the blob's frost and ground, the sandstone's steps and the dimple's zoom, one for the list (listEffect).
      Its shape is none: each card plays its own palette's (cardEffect). Its path and the aurora's range's color are
      none, every card behind the designed range: the range is the editor's alone (listEffect). The style is auto and
      the list's
      steps stay auto while one plays, its address's `steps` the effect's own where it takes them (EFFECT_KINDS), the
      angle and the soft leaving while the blob does. */
  effect: Effect | null;
}
/** What was just chosen (a style or an effect) or is being set (steps, an angle, the soft, the grain, how the effect
    plays), which the pictures draw before the route takes it. */
export type ViewDraft = Partial<Omit<ListView, "size">>;
/** The view the pictures draw: the list's with a draft over it. */
export const drafted = (view: ListView, draft?: ViewDraft | null): ListView =>
  draft ? { ...view, ...draft } : view;
/* a view that draws every palette as its save kept it: no style and no effect set */
const asKept = (view: ListView): boolean => view.style === "auto" && !view.effect;

/** Every palette in its own view. */
export const AS_SAVED: ListView = {
  style: "auto",
  steps: "auto",
  angle: "auto",
  soft: 0,
  grain: 0,
  size: null,
  effect: null
};

const whole = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** The parameters a list's view is read from, in the order its address writes them. */
export const VIEW_PARAMS: readonly string[] = [
  "style",
  "steps",
  "angle",
  "soft",
  "grain",
  "size",
  "speed",
  "fps",
  "roam",
  "zoom",
  "frost",
  "bg"
];

/** An effect as a list plays it: its shape and its path left to each card, which plays its own palette's shape behind
    the designed range, and the aurora's range's color too, which goes with the range (EFFECT_KINDS' path): the range
    is the editor's alone (John, 14 Nov 2026: "hide the shape options for aurora on the list routes. it should only be
    for the editor", then of its background: "maybe lets make that another setting that isnt visible on the list
    pages"). */
export const listEffect = (effect: Effect | null): Effect | null =>
  effect && {
    ...effect,
    look: {
      ...effect.look,
      shape: null,
      path: null,
      bg: EFFECT_KINDS[effect.kind].path ? null : effect.look.bg
    }
  };

/** The view a list's address names; what it leaves out or cannot read is auto. Steps under three are three. An
    effect's style names it, read as a palette's address reads it (engine/effect.ts), less its shape and its path
    (listEffect). */
export function readListView(search: Readonly<Record<string, unknown>>): ListView {
  const said = (name: string) => {
    const value = search[name];
    const one = Array.isArray(value) ? value[0] : value;
    return one === undefined || one === null ? null : String(one);
  };
  const effect = parseEffect({ get: said });
  const steps = whole(search.steps, 1, STEPS_MAX);
  const angle = whole(search.angle, 0, 360);
  return {
    style: isStyle(search.style) ? search.style : "auto",
    steps: effect || steps === null ? "auto" : Math.max(steps, STEPS_MIN),
    angle: effect?.kind === "blob" || angle === null ? "auto" : angle,
    soft: effect && !EFFECT_KINDS[effect.kind].soft ? 0 : (whole(search.soft, 1, SOFT_MAX) ?? 0),
    grain: whole(search.grain, 1, GRAIN_MAX) ?? 0,
    size: typeof search.size === "string" ? parseSize(search.size) : null,
    effect: listEffect(effect)
  };
}

/** The view an address's query names, each parameter as it stands first. */
export const listViewOf = (params: URLSearchParams): ListView =>
  readListView(Object.fromEntries(VIEW_PARAMS.map(name => [name, params.get(name)])));

/** A list's own view over the one a pasted link draws in: each part the list leaves to every palette takes the
    link's, its style and its effect as one. */
export const viewOver = (own: ListView, said: ListView): ListView => {
  const styled = own.style !== "auto" || own.effect !== null;
  const effect = styled ? own.effect : said.effect;
  return {
    style: styled ? own.style : said.style,
    effect,
    steps: own.steps === "auto" && !own.effect ? said.steps : own.steps,
    angle: effect?.kind === "blob" ? "auto" : own.angle === "auto" ? said.angle : own.angle,
    soft: effect && !EFFECT_KINDS[effect.kind].soft ? 0 : own.soft || said.soft,
    grain: own.grain || said.grain,
    size: own.size ?? said.size
  };
};

/* an effect's parameters after the angle and the size, as a palette's address writes them, each one there: the
   numbers as numbers, which the router writes unquoted */
function effectParams(effect: Effect | null): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {
    speed: undefined,
    fps: undefined,
    roam: undefined,
    zoom: undefined,
    frost: undefined,
    path: undefined,
    bg: undefined
  };
  for (const part of effect ? effectParts(effect) : []) {
    const [name, value] = part.split("=");
    /* a ground and a path are words (a path is written as it is, its commas and colons unescaped) */
    out[name] = name === "bg" ? decodeURIComponent(value) : name === "path" ? value : Number(value);
  }
  return out;
}

/** A view as a list's search params, ready to merge over the address's: auto is no param. The style and the effect
    are written together, one `style` naming either, the steps leave while an effect plays and the angle and the soft
    while the blob does. */
export function viewParams(view: Partial<ListView>): Record<string, string | number | undefined> {
  const out: Record<string, string | number | undefined> = {};
  const effect = view.effect ?? null;
  const blob = effect?.kind === "blob";
  const unsoft = !!effect && !EFFECT_KINDS[effect.kind].soft;
  const styled = "style" in view || "effect" in view;
  if (styled) out.style = effect ? effect.kind : view.style === "auto" ? undefined : view.style;
  if ("steps" in view || effect)
    out.steps = effect || view.steps === "auto" ? undefined : view.steps;
  if ("angle" in view || blob) out.angle = blob || view.angle === "auto" ? undefined : view.angle;
  if ("soft" in view || unsoft) out.soft = unsoft ? undefined : view.soft || undefined;
  if ("grain" in view) out.grain = view.grain || undefined;
  if ("size" in view) out.size = sizeParam(view.size) ?? undefined;
  return styled ? { ...out, ...effectParams(effect) } : out;
}

/** An effect chosen for the list, as its address will say it (viewParams): the style and the steps let go, and the angle
    and the soft of one that takes none. */
export const chosenEffect = (effect: Effect): ViewDraft => ({
  style: "auto",
  steps: "auto",
  effect,
  ...(effect.kind === "blob" ? { angle: "auto" } : {}),
  ...(EFFECT_KINDS[effect.kind].soft ? {} : { soft: 0 })
});

/** A list's search with a change over its own, in the lists' one order: the words, the view, whatever else the
    address says, then the selection. An address written in another order is one the Worker redirects on a reload. */
export function inOrder(
  search: Readonly<Record<string, unknown>>,
  change: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  const {
    q,
    style,
    steps,
    angle,
    soft,
    grain,
    size,
    speed,
    fps,
    roam,
    zoom,
    frost,
    path,
    bg,
    selection,
    ...rest
  } = { ...search, ...change };
  return {
    q,
    style,
    steps,
    angle,
    soft,
    grain,
    size,
    speed,
    fps,
    roam,
    zoom,
    frost,
    path,
    bg,
    ...rest,
    selection
  };
}

/** The effect a save kept in a palette's look (editor/look.ts's lookQuery), as the palette's address reads it: a
    blob in the palette's own shape where the look names none; null for a look with no effect. What a card reads of a
    look, with the list's own readers. */
export function lookEffect(seed: string, look: string): Effect | null {
  const effect = parseEffect(new URLSearchParams(look));
  return effect?.kind === "blob" && effect.look.shape === null
    ? { ...effect, look: { ...effect.look, shape: blobShapeOf(seed) } }
    : effect;
}

/** The soft and the grain a save kept in a palette's look, as its address reads them: what a card draws, with the
    effect the look kept, while its list draws every palette as saved (drawnIn's `kept`), the soft none where that
    effect takes none. None for no look. */
export function lookFinish(look: string | null | undefined): Pick<Drawn, "soft" | "grain"> {
  if (!look) return {};
  const params = new URLSearchParams(look);
  const finish = finishOf(parseView(params));
  const effect = parseEffect(params);
  return effect ? effectFinish(effect.kind, finish) : finish;
}

/** Done once a list's cards can draw the looks their saves kept: the blur's code, where one of them is soft. A list's
    route waits for it with its palettes, as for its own view's (effectsReady), so the server draws a kept soft too. */
export const keptReady = (looks: readonly (string | null | undefined)[]): Promise<void> =>
  looks.some(look => lookFinish(look).soft) ? loadSoft().catch(() => {}) : Promise.resolve();

/** The effect a card plays, its link opens and its files take: the list's in its palette's own shape (cardEffect), else
    the card's own as its save kept it (`kept`) while the list draws every palette as saved, no style and no effect
    set. */
export const cardPlays = (view: ListView, seed: string, kept: Effect | null): Effect | null =>
  view.effect ? cardEffect(view.effect, seed) : asKept(view) ? kept : null;

/** The effect a card plays: the list's, in its palette's own shape. The glass's is its design; the blob's is the one
    its seed suggests, which the editor settles a blob with none to, so a card plays the blob its link opens. */
export const cardEffect = (effect: Effect, seed: string): Effect =>
  effect.kind === "blob"
    ? { ...effect, look: { ...effect.look, shape: blobShapeOf(seed) } }
    : effect;

/* each seed's keyframe count, read once: a change of the view reads every card's palette again */
const KEYFRAMES_KEPT = 2048;
const keyframes = new Map<string, number>();
function keyframesOf(seed: string): number {
  let n = keyframes.get(seed);
  if (n === undefined) {
    n = decodePalette(seed)?.anchors.length ?? 2;
    if (keyframes.size >= KEYFRAMES_KEPT) keyframes.delete(keyframes.keys().next().value!);
    keyframes.set(seed, n);
  }
  return n;
}

/** A palette as a list draws it: the list's view over the palette's own, a draft over both, and never fewer steps
    than keyframes. Where the list sets no angle, each palette's own turns its card, but under an effect of the
    list's that stands upright (engine/effect.ts effectAutoAngle: the aurora), which every card then plays at 90,
    as its page does. `shows` is what a picture shows where that is not the list's own effect: the effect a tile of
    the menu previews, which turns it as it will once chosen (the aurora upright on a list that plays none; John,
    11 Nov 2026, of the aurora's Auto on staging: "i dont see it in staging"), or null for a picture that is the
    palette's gradient whatever the list plays, which lies at the palette's own. The soft and the grain are the
    list's or the draft's; where the list draws every palette as saved (no style, no effect and none of either set),
    the ones its save kept (`kept`, lookFinish), as the card plays the effect it kept (cardPlays). A field turned off
    draws none while it is set, and a choice that lets the style go draws the kept ones at once. */
export function drawnIn(
  own: Drawn,
  view: ListView,
  draft?: ViewDraft | null,
  kept?: Pick<Drawn, "soft" | "grain">,
  shows?: Effect | null
): Drawn {
  const set = drafted(view, draft);
  const v = effectiveView(own, set);
  /* the effect the picture plays: the one it is said to show, else the list's, or the one being set in its menu */
  const playing = shows !== undefined ? shows : set.effect;
  const turned = playing && set.angle === "auto" ? effectAutoAngle(playing.kind, v.angle) : v.angle;
  const finish = (part: "soft" | "grain"): number =>
    set[part] ||
    (asKept(set) && (draft?.[part] === undefined || "style" in draft) ? (kept?.[part] ?? 0) : 0);
  const soft = finish("soft");
  const grain = finish("grain");
  return {
    seed: own.seed,
    ...v,
    angle: turned,
    steps: Math.max(v.steps, keyframesOf(own.seed)),
    ...(soft ? { soft } : {}),
    ...(grain ? { grain } : {})
  };
}

/* the effects the cards can draw at once: their pictures' code and their stills' are here */
const drawable = new Set<Effect["kind"]>();
/** Whether the cards can draw an effect in the frame that asks for it. */
export const cardsDraw = (kind: Effect["kind"]): boolean => drawable.has(kind);
/** Done once they can. The browser's alone. */
export const readyCards = (kind: Effect["kind"]): Promise<void> =>
  import("./card-effect.tsx")
    .then(m => m.readyCardEffects(kind))
    .then(() => void drawable.add(kind));

/** Done once a list's cards can draw the effect its view plays, their pictures' code asked for with the page's data:
    a list reached in the app shows no card empty while it comes. At once on the server and where none plays. */
export const effectsReady = (view: ListView): Promise<void> =>
  Promise.all([
    isServer || !view.effect ? null : readyCards(view.effect.kind).catch(() => {}),
    /* and a soft view's blur, on the server too, which draws the cards with it (lib/picture.ts) */
    finishReady(view)
  ]).then(() => {});

/** The effect a list's cards show: the view's, a draft's over it, an effect previewed over both (`peeked`), and none
    while a gradient's style is previewed. */
export const shownEffect = (
  view: ListView,
  draft: ViewDraft | null,
  peek: Style | null,
  peeked: Effect | null = null
): Effect | null => (peek ? null : (peeked ?? drafted(view, draft).effect));

/** The peeks and the draft the frame holds for the page's cards, and the page's first palette for the control's
    swatch. A style's tile rested on previews the style (`peek`), an effect's the effect (`peekedEffect`), as the
    editor's stage previews them; one lets the other go, and `setPeek(null)` lets both go. */
export function createAppearance(first: Accessor<Drawn | null>) {
  const [peek, setStyle] = createSignal<Style | null>(null);
  const [peekedEffect, setEffect] = createSignal<Effect | null>(null);
  // the control's cleanup lets go of a draft still waiting
  const [draft, setDraft] = createSignal<ViewDraft | null>(null, { ownedWrite: true });
  const setPeek = (style: Style | null) => {
    setEffect(null);
    setStyle(style);
  };
  const peekEffect = (effect: Effect | null) => {
    setStyle(null);
    setEffect(effect);
  };
  let ahead: (() => void) | null = null;
  return {
    first,
    peek,
    setPeek,
    peekedEffect,
    peekEffect,
    draft,
    setDraft,
    /** the reader reaches for the control: what the page needs to draw a choice of it is asked for */
    reach: () => ahead?.(),
    /** has `ask` asked then, while the page that says so stands */
    whenReached: (ask: () => void) => {
      ahead = ask;
      onCleanup(() => {
        if (ahead === ask) ahead = null;
      });
    }
  };
}
export const AppearanceContext = createContext<ReturnType<typeof createAppearance>>();

/* The tab's memory of the reader's view, in sessionStorage: what the last page that drew palettes was drawn in. Until
   the page is live it is As saved on both sides, so the server's links and the first render's agree. */
const KEY = "grabient-view";
const [remembered, setRemembered] = createSignal<ListView>(AS_SAVED);
/* the same view, plain: a page's effect compares against it without reading the signal */
let kept: ListView = AS_SAVED;
let live = false;
/* the view of the list the document opened on, which it drew before the memory was live */
let opened: ListView | null = null;

/** The reader's view, as this tab remembers it. */
export const rememberedView = remembered;
/** The same, plain: what a change to one part merges into, which a second change in the same task must see. */
export const rememberedNow = (): ListView => kept;

/** Reads the tab's memory once the page is live. A document that opened on a list takes that list's view over the
    one kept, As saved included: its address is what the reader sees. */
export function recallView(): void {
  if (isServer || live) return;
  live = true;
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    if (stored && typeof stored === "object") {
      kept = readListView(viewParams(stored));
      setRemembered(kept);
    }
  } catch {
    /* nothing kept, or storage refused: As saved */
  }
  if (opened) rememberView(opened);
}

/** Remembers the view a page drew its palettes in. */
export function rememberView(view: ListView): void {
  if (isServer) return;
  if (!live) {
    opened = view;
    return;
  }
  if (inView("", kept) === inView("", view)) return;
  kept = view;
  setRemembered(view);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(view));
  } catch {
    /* the page still remembers it */
  }
}

/** The view a list takes when Back or Forward returns to it: its address's own, with each choice the reader made
    since the entry was left as it stands now, a cleared one included. `left` is what the tab remembered at the
    leaving; with no record of it every choice counts. */
export function viewSince(own: ListView, left: ListView | undefined, now: ListView): ListView {
  const was = left && viewParams(left);
  const is = viewParams(now);
  const made = (...names: string[]) => !was || names.some(name => was[name] !== is[name]);
  /* the style and the effect are one choice, as one `style` names either; an effect's steps are its look's, where it
     takes them (the sandstone's), as its address writes them in the gradients' steps' place */
  const playing = now.effect ?? own.effect;
  const look = made(
    "style",
    "speed",
    "fps",
    "roam",
    "zoom",
    "frost",
    "path",
    "bg",
    ...(playing && EFFECT_KINDS[playing.kind].steps ? ["steps"] : [])
  );
  return {
    style: look ? now.style : own.style,
    steps: made("steps") ? now.steps : own.steps,
    angle: made("angle") ? now.angle : own.angle,
    soft: made("soft") ? now.soft : own.soft,
    grain: made("grain") ? now.grain : own.grain,
    size: made("size") ? now.size : own.size,
    effect: look ? now.effect : own.effect
  };
}

/* What the tab remembered when each history entry was left, by the entry's place in the history, for the entries
   this document has shown: the last of them, as many as a browser keeps to go back to. */
const ENTRIES_KEPT = 100;
const leftWith = new Map<number, ListView>();
let entry = 0;
let returned: { left: ListView | undefined; now: ListView } | null = null;

/** The history moved to the entry at `at`: `pushed` after the one on screen, or `returned` to by Back or Forward.
    Neither is the document's first entry or one replaced, which leave no entry. */
export function landView(at: number, how?: "pushed" | "returned"): void {
  returned = null;
  if (how) {
    // set again, an entry moves to the end, so the first is the one left longest ago
    leftWith.delete(entry);
    leftWith.set(entry, kept);
    if (leftWith.size > ENTRIES_KEPT) leftWith.delete(leftWith.keys().next().value!);
    if (how === "returned") returned = { left: leftWith.get(at), now: kept };
    // a push takes the place of every entry after the one left
    else for (const later of [...leftWith.keys()]) if (later >= at) leftWith.delete(later);
  }
  entry = at;
}

/** The view a list at an address is about to stand in: its own, or the one it takes where Back or Forward returned to
    it. */
export const viewToCome = (own: ListView): ListView =>
  returned ? viewSince(own, returned.left, returned.now) : own;
/** The view a list that Back or Forward returned to takes over its address's own, once: null where the address has
    it already, or the page was reached another way. */
export function returnedView(own: ListView): ListView | null {
  const view = viewToCome(own);
  returned = null;
  return inView("", view) === inView("", own) ? null : view;
}

/** A page that draws palettes, in the reader's view: `/palettes` with the style or the effect, steps, angle and size
    remembered. */
export function inView(path: string, view: ListView = remembered()): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(viewParams(view)))
    if (value !== undefined) params.set(name, String(value));
  return params.size ? `${path}?${params}` : path;
}

/** A palette's page in the reader's view: what they set for every palette over the editor's own defaults, which its
    address leaves out, and the effect they set, playing in the palette's own shape. */
export function newPaletteHref(seed: string): string {
  const view = remembered();
  return seedAddress({
    seed,
    view: {
      style: view.style === "auto" ? DEFAULT_STYLE : view.style,
      steps: Math.max(view.steps === "auto" ? DEFAULT_STEPS : view.steps, keyframesOf(seed)),
      angle: view.angle === "auto" ? DEFAULT_ANGLE : view.angle,
      size: view.size
    },
    effect: view.effect && cardEffect(view.effect, seed)
  });
}

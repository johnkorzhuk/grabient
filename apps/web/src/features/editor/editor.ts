import { type Axis, canonical, decodePalette, encodePalette, type Palette } from "@grabient/engine";
import { hexToSrgb, lchToP3, lchToSrgb, toCssP3, toHex } from "@grabient/engine/color.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import { addKeyframe, anchorHueWalls, type Lock, removeKeyframes } from "@grabient/engine/edits.ts";
import {
  EFFECT_KINDS,
  type Effect,
  type EffectKind,
  effectAutoAngle
} from "@grabient/engine/effect.ts";
import { clamp } from "@grabient/engine/math.ts";
import { hexAnchor } from "@grabient/engine/spec.ts";
import {
  clampSize,
  GRAIN_MAX,
  isStyle,
  type SizeChoice,
  SOFT_MAX,
  STEPS_MAX,
  STEPS_MIN,
  type Style,
  sizeParam,
  type View
} from "@grabient/engine/view.ts";
import { t } from "@grabient/i18n";
import type { PickMode } from "@grabient/ui/Keyframes.tsx";
import { keyPress } from "@grabient/ui/keys.ts";
import { createLive } from "@grabient/ui/live.ts";
import { isServer } from "@solidjs/web";
import { createMemo, createSignal, onCleanup, onSettled, untrack } from "solid-js";
import { toast } from "../../app/toast.ts";
import {
  edited,
  nextRedo,
  nextUndo,
  redo as redoPage,
  undo as undoPage,
  walkEdits
} from "../../app/undo.ts";
import {
  type ListView,
  listEffect,
  readListView,
  rememberedNow,
  rememberView,
  viewParams
} from "../list/appearance.ts";
import { type Locks, type Opened, SEED_SHAPE, type SeedPage } from "./address.ts";
import { createEdits, type EditsSnapshot } from "./edits.ts";
import { createEffects, type EffectState, effectReaders } from "./effects.ts";
import * as ops from "./ops.ts";

/* The editor's state over one palette: the palette, how it is drawn, what Random keeps, which keyframes are held,
   what a press under the pointer would show, and the palette's undo. Every palette goes in through `canonical`, so
   what the editor holds is what its seed decodes to and the screen, the address and a reload agree bit for bit.
   Made by the editor's page, for as long as it is mounted, where a new address lands in it (`arrive`); and by a figure
   over a palette of its own (About's), whose undo is its own. */

/** A stop as the screen paints it: its hex always (the label and what files write), and its Display-P3 color where
    the screen shows more than sRGB, which painting prefers. */
export interface Paint {
  hex: string;
  paint?: string;
}
/** A stop of the picture and the strip: its Display-P3 color on every screen, since their styles choose, so what the
    server drew without knowing the screen is what stands. */
export interface StopPaint extends Paint {
  p3: string;
}
/** What a press under the pointer would write, painted before it is: a palette, a style, or both, or an effect the
    picture plays in place of the one chosen (null: the gradient, as a style's tile gives it). */
interface Peek {
  palette?: Palette;
  style?: Style;
  effect?: EffectKind | null;
}

const stopsOf = (P: Palette, steps: number, wide: boolean): StopPaint[] =>
  sampleStops(P, ops.clampSteps(steps, P.anchors.length)).map(s => {
    const p3 = toCssP3(lchToP3(...s.lch));
    return { hex: s.hex, p3, ...(wide ? { paint: p3 } : {}) };
  });
/** One color per keyframe, at its place: a near gray's at its own tint's hue, whatever hue it carries. */
const keyframesOf = (P: Palette, wide: boolean): Paint[] =>
  P.anchors.map(a => {
    const h = a.own ?? a.h;
    return {
      hex: toHex(lchToSrgb(a.l, a.c, h)),
      ...(wide ? { paint: toCssP3(lchToP3(a.l, a.c, h)) } : {})
    };
  });

/* A step of the undo is the seed it leads to, then the stop count the edit found and left: an undo puts back the count
   the edit found if the count still stands where the edit left it, and a redo the other way, so a count the reader set
   since stays. A palette put in with a look of its own then says the look it found and the one it left, which go by the
   same rule. */
type Look = Pick<View, "style" | "angle">;
const lookOf = (at: Look) => `${at.style}@${at.angle}`;
const stepOf = (seed: string, before: number, after: number, looks: readonly Look[] = []) =>
  [seed, before, after, ...looks.map(lookOf)].join("|");
const partsOf = (value: string) => {
  const [seed, before, after, found, left] = value.split("|");
  return { seed, before: Number(before), after: Number(after), found, left };
};
/** The look a step says, where an address could carry it. Stored browser data is untrusted. */
function lookIn(said = ""): Look | null {
  const [style, angle] = said.split("@");
  return isStyle(style) && isAngle(Number(angle)) ? { style, angle: Number(angle) } : null;
}

/** Whether the screen shows Display-P3, followed live: a laptop moved to another monitor changes it. */
function createWide() {
  const query = isServer ? null : matchMedia("(color-gamut: p3)");
  const able = () => !!query?.matches && CSS.supports("color", "color(display-p3 1 0 0)");
  const live = createLive();
  const [wide, setWide] = createSignal(able());
  const follow = () => setWide(able());
  query?.addEventListener("change", follow);
  onCleanup(() => query?.removeEventListener("change", follow));
  return () => live() && wide();
}

/** The palette's state as the editor's parts read it. The editor's own, or a part's own copy of it (trail.ts). */
export interface EditorState extends EffectState {
  palette: () => Palette;
  /** the palette as its address spells it */
  seed: () => string;
  steps: () => number;
  style: () => Style;
  /** the angle last set, whatever shows: `opened` says whether the reader set it, and `angleIn` where a picture lies */
  angleSet: () => number;
  /** the finish over any style, 0 for none */
  soft: () => number;
  grain: () => number;
  /** the view the page opened with, and which of its parts the reader has set since */
  opened: () => Opened;
  locks: () => Locks;
  held: () => number[];
  /** where along the palette a plot or the color solid is being read, for the strip to lift that stop */
  reading: () => number | null;
  stops: () => StopPaint[];
  keyframes: () => Paint[];
  shownPalette: () => Palette;
  shownStyle: () => Style;
  /** the effect the picture plays: the one chosen, or the one a tile under the pointer shows */
  shownEffect: () => EffectKind | null;
  shownStops: () => StopPaint[];
  shownKeyframes: () => Paint[];
}

/** What the parts read of a state: the numbers the fields say, and what the presses can do and would. */
export function readersOf(at: EditorState) {
  const K = () => at.palette().anchors.length;
  const span = () => ops.travelSpan(at.held(), K());
  const partial = () => ops.isPartial(at.held(), K());
  const effects = effectReaders(at);
  /* The angle the picture takes while `kind` shows, none for a gradient. One the reader set is theirs, whatever
     shows. With none set (the menu's Auto) it is the page's own, as it opened, which turns the palette's gradient
     and every effect an angle turns, but an effect that stands upright (engine/effect.ts effectAutoAngle: the
     aurora), which is at 90 until the reader turns it (John, 11 Nov 2026, of the aurora lying on its side at a
     palette's own angle: "make auto 90 deg for this one"); a gradient shown after it has the page's own again. */
  const angleIn = (kind: EffectKind | null): number => {
    const page = at.opened();
    if (page.set.angle) return at.angleSet();
    return kind ? effectAutoAngle(kind, page.angle) : page.angle;
  };
  return {
    ...at,
    K,
    /** The angle of what the page plays, which its address, its files, its saves and its name take. */
    angle: () => angleIn(at.plays()),
    /** The angle the picture takes while `kind` shows, none for a gradient: a layer, a tile or a swatch of a kind
        draws at its own, so a tile under the pointer shows the aurora upright over a page turned another way. */
    angleIn,
    /** The soft the picture takes while `kind` shows: the reader's, none for an effect that takes none (the blob,
        whose frost softens it), the reader's kept to give back. */
    softIn: (kind: EffectKind | null): number => (kind && !EFFECT_KINDS[kind].soft ? 0 : at.soft()),
    effects,
    effect: effects.effect,
    /** what a copy or a download takes: the palette as it is, never one a press under the pointer shows */
    stopsTaken: () => sampleStops(at.palette(), ops.clampSteps(at.steps(), K())),
    lead: () => at.held()[0] ?? -1,
    whole: () => ops.isWhole(at.held(), K()),
    partial,
    multi: () => at.held().length > 1,
    heldMean: (axis: "l" | "c") => ops.heldMean(at.palette(), at.held(), axis),
    lightnessEnds: () => ops.lightnessEnds(at.palette()),
    chromaPeak: () => ops.chromaPeak(at.palette()),
    hueStart: () => ops.hueStart(at.palette()),
    travel: () => ops.travel(at.palette()),
    travelRange: () => ops.travelRange(at.palette()),
    travelSpan: span,
    spanTravel: () => ops.spanTravelOf(at.palette(), span()),
    spanTravelRange: () => ops.spanTravelRange(at.palette(), span()),
    straightenSpan: () => ops.straightenSpan(at.held(), K()),
    canStraighten: () => ops.canStraighten(at.palette(), at.held()),
    straightened: () => ops.straightened(at.palette(), at.held()),
    canReverse: () => ops.canReverse(at.held()),
    reversed: () => ops.reversed(at.palette(), at.held()),
    inverted: () => ops.inverted(at.palette(), at.held()),
    locked: (k: Lock) => ops.keptLocks(at.locks(), partial()).includes(k),
    canRandom: () => ops.canRandom(at.locks(), partial())
  };
}

export function createPaletteEditor(
  start: SeedPage,
  saved?: { edits?: unknown; opened?: unknown },
  /** a figure's own palette, never a page's: nothing done to it is said on the page's line or remembered for the
      tab, and its undo walks its own edits alone */
  own = false,
  /** the server drew this page: what this browser keeps of it is read as its address arrives, once it is live */
  sent = false,
  /** the stop count an edit leaves, by the rule of what works the palette (ops.ts) */
  stepsAfter = ops.stepsAfter
) {
  const [palette, setPalette] = createSignal(start.palette);
  const [steps, setSteps] = createSignal(start.view.steps);
  const [style, setStyle] = createSignal(start.view.style);
  const [angle, setAngle] = createSignal(start.view.angle);
  /* the finish over any style, none at 0: no palette has its own, so it is the reader's alone, as an effect is, and
     Reset gives back what the page opened with */
  const [soft, setSoft] = createSignal(start.view.soft ?? 0);
  const [grain, setGrain] = createSignal(start.view.grain ?? 0);
  let finishOpened = { soft: start.view.soft ?? 0, grain: start.view.grain ?? 0 };
  const [size, setSize] = createSignal<SizeChoice | null>(start.view.size ?? null);
  const [locks, setLocks] = createSignal<Locks>(start.locks);
  const [selecting, setSelecting] = createSignal(start.selection);
  const [opened, setOpened] = createSignal<Opened>(openedOf(start, saved?.opened));
  /* the effect the picture plays instead of the gradient, and how each plays (effects.ts) */
  const effects = createEffects(
    start.effect ?? null,
    start.styled ?? false,
    () => encodePalette(palette()),
    own,
    /* an effect the reader picks goes for the lists as a style does, each card in its own palette's shape behind the
       designed range */
    effect => remember({ effect: listEffect(effect) }),
    sent
  );
  /* the palette the page opened on, which an admin's Save replaces and a copy counts as used: its entry keeps it, so a
     reload of an edited palette still knows where it began */
  const [openedSeed, setOpenedSeed] = createSignal(seedIn(saved?.edits) ?? start.seed);
  const seed = createMemo(() => encodePalette(palette()));
  const K = () => palette().anchors.length;
  const wide = createWide();

  /* the hold: which keyframes the rows speak for, and where the last press that was no run landed */
  const [holdRaw, setHold] = createSignal<number[]>([]);
  let from = 0;
  /* where it landed before the last pick, for a hold given back (restore) */
  let fromBefore = 0;
  const held = createMemo(() => ops.heldIn(holdRaw(), K()));

  const [peek, setPeek] = createSignal<Peek | null>(null);
  /* where along the palette a plot or the color solid is being read, for the strip to lift that stop */
  const [reading, setReading] = createSignal<number | null>(null);

  const stops = createMemo(() => stopsOf(palette(), steps(), wide()));
  const keyframes = createMemo(() => keyframesOf(palette(), wide()));
  /* memos, which tell only of a change: a preview of a style, and its end, leave the palette shown as it is, so what
     draws the palette draws nothing */
  const shownPalette = createMemo(() => peek()?.palette ?? palette());
  const shownStyle = createMemo(() => peek()?.style ?? style());
  const shownEffect = createMemo((): EffectKind | null => {
    const p = peek();
    return p?.effect !== undefined ? p.effect : effects.kind();
  });
  const shownStops = createMemo(() => {
    const P = peek()?.palette;
    return P ? stopsOf(P, steps(), wide()) : stops();
  });
  const shownKeyframes = createMemo(() => {
    const P = peek()?.palette;
    return P ? keyframesOf(P, wide()) : keyframes();
  });

  /* the pointers down now: a gesture one makes waits for its release */
  const pointers = new Set<number>();
  /* the same, followed: what a drag changes every frame and nobody reads until it ends (the address) waits for it */
  const [pressing, setPressing] = createSignal(false);
  /* the undo's own reads are plain; this makes what shows them follow. The editor's own cleanup writes it too, where it
     ends a gesture still under way */
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  const edits = createEdits({
    first: stepOf(start.seed, start.view.steps, start.view.steps),
    saved: saved?.edits,
    same: (a, b) => partsOf(a).seed === partsOf(b).seed,
    keyPress,
    pressed: () => pointers.size > 0,
    changed: () => setVersion(n => n + 1),
    apply(value, edit, back) {
      const P = decodePalette(partsOf(value).seed);
      if (!P) return;
      const made = partsOf(edit);
      const now = untrack(steps);
      const asked = back
        ? now === made.after
          ? made.before
          : undefined
        : now === made.before
          ? made.after
          : undefined;
      if (P.anchors.length !== untrack(K)) setHold([]);
      put(P, asked);
      const [stood, next] = back ? [made.left, made.found] : [made.found, made.left];
      const look = stood === lookNow() ? lookIn(next) : null;
      if (look) setLook(look);
    }
  });
  /* what reads the undo reads it through the version, so it follows each change */
  const tracked =
    <T>(read: () => T) =>
    () => {
      version();
      return read();
    };
  /* the page's undo walks these edits with its steps while the editor is open */
  if (!own)
    onSettled(() => {
      walkEdits({
        position: tracked(edits.position),
        canUndo: tracked(edits.canUndo),
        canRedo: tracked(edits.canRedo),
        undo: edits.undo,
        redo: edits.redo,
        dropRedo: edits.dropRedo
      });
      return () => walkEdits(null);
    });

  /* A press closes every gesture under way, and the gesture a pointer made ends when the last pointer lifts, once the
     release itself has been handled. One the page took from a pointer, for a scroll or a pinch's zoom wherever its
     fingers landed, ends where it began: whatever the controls wrote goes back. */
  if (!isServer) {
    let taken = false;
    let ending: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(ending);
      if (taken) edits.revert();
      else edits.close();
      taken = false;
      setPressing(pointers.size > 0);
    };
    const down = (e: PointerEvent) => {
      if (!pointers.size) end();
      pointers.add(e.pointerId);
      setPressing(true);
    };
    const lift = (e: PointerEvent) => {
      if (pointers.delete(e.pointerId) && !pointers.size) ending = setTimeout(end, 0);
    };
    const cancel = (e: PointerEvent) => {
      if (pointers.has(e.pointerId)) taken = true;
      lift(e);
    };
    /* a release outside the window can go unreported: a pointer moving with no button down has lifted */
    const moved = (e: PointerEvent) => {
      if (!e.buttons) lift(e);
    };
    const away = () => {
      pointers.clear();
      end();
    };
    addEventListener("pointerdown", down, true);
    addEventListener("pointerup", lift, true);
    addEventListener("pointercancel", cancel, true);
    addEventListener("pointermove", moved, true);
    addEventListener("blur", away);
    onCleanup(() => {
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointerup", lift, true);
      removeEventListener("pointercancel", cancel, true);
      removeEventListener("pointermove", moved, true);
      removeEventListener("blur", away);
      clearTimeout(ending);
      edits.close();
    });
  }

  /* the shapes the Chroma and Travel rows keep while a drag takes them to nothing; any other write forgets them */
  const shapes = ops.createShapes();
  /** A palette into the editor, canonical, the stop count riding it, without telling the undo. */
  function put(next: Palette, asked?: number) {
    const P = canonical(next);
    const before = untrack(steps);
    const after = stepsAfter(before, untrack(K), P.anchors.length, asked);
    setPalette(P);
    setSteps(after);
    return { P, before, after };
  }
  const lookHere = (): Look => ({ style: untrack(style), angle: untrack(angle) });
  const lookNow = () => lookOf(lookHere());
  /** How the palette is drawn, as an edit brings it or its undo gives it back: the reader's, as the menu's presses are. */
  function setLook(look: Look) {
    markSet("style");
    markSet("angle");
    setStyle(look.style);
    setAngle(look.angle);
  }
  /** An edit: a step of its own with `alone` (a press), otherwise part of the gesture under way. With a view, how it is
      drawn is the edit's too. */
  function write(
    next: Palette,
    alone = false,
    keepShapes = false,
    view?: Look & Pick<View, "steps">
  ) {
    if (!keepShapes) shapes.forget();
    const found = lookHere();
    const { P, before, after } = put(next, view?.steps);
    if (view) setLook(view);
    const was = edits.position();
    edits.edit(stepOf(encodePalette(P), before, after, view && [found, view]), alone);
    if (!own && edits.position() > was) edited();
  }
  const now = () => untrack(palette);
  const nowHeld = () => untrack(held);

  function pick(i: number, mode: PickMode) {
    const next = ops.pick(nowHeld(), from, i, mode);
    fromBefore = from;
    from = next.from;
    setHold(next.held);
  }
  /** The hold before the last pick, given back: a plot's dot dragged to a new value holds what was held before */
  function restore(selection: readonly number[]) {
    from = fromBefore;
    setHold([...selection]);
  }

  /* the view: never a step of the undo, never a history entry. A part the reader sets is theirs for the tab, as a
     list's is: the next page that draws palettes takes it. */
  const markSet = (part: keyof Opened["set"]) => {
    setOpened(o => ({ ...o, set: { ...o.set, [part]: true } }));
  };
  const remember = (patch: Partial<ListView>) => {
    if (!own) rememberView({ ...rememberedNow(), ...patch });
  };
  /* when a press last turned the palette into another at once (Random, Reverse, Invert, an undo or a redo), for the
     page to say what it became */
  let turned = 0;
  const turning =
    <A extends unknown[]>(run: (...args: A) => void) =>
    (...args: A) => {
      turned = performance.now();
      run(...args);
    };
  /* how an address draws the palette, what Random keeps and whether the selection has the stage */
  const take = (page: SeedPage) => {
    setSteps(page.view.steps);
    setStyle(page.view.style);
    setAngle(page.view.angle);
    setSoft(page.view.soft ?? 0);
    setGrain(page.view.grain ?? 0);
    setSize(page.view.size ?? null);
    setLocks(page.locks);
    setSelecting(page.selection);
  };

  const state = readersOf({
    palette,
    seed,
    steps,
    style,
    angleSet: angle,
    soft,
    grain,
    opened,
    ...effects.state,
    locks,
    held,
    reading,
    stops,
    keyframes,
    shownPalette,
    shownStyle,
    shownEffect,
    shownStops,
    shownKeyframes
  });

  return {
    ...state,
    size,
    selecting,
    openedSeed,
    setOpenedSeed,
    wide,
    effects,
    setReading,
    /** a pointer is down: a press, or a drag under way */
    pressing,
    setPeek: (P: Palette | null) => setPeek(P ? { palette: P } : null),
    /* a style's tile shows the gradient, as its press would, over an effect playing */
    peekStyle: (s: Style | null) => setPeek(s ? { style: s, effect: null } : null),
    peekEffect: (k: EffectKind) => setPeek({ effect: k }),
    clearPeek: () => setPeek(null),

    /* the hold */
    pick,
    restore,
    sweep(a: number, b: number) {
      from = a;
      setHold(ops.run(a, b));
    },
    holdAll: () => setHold(ops.run(0, untrack(K) - 1)),
    letGo: () => setHold([]),

    /* the keyframes' numbers and the plots */
    nudge(i: number, axis: Axis, v: number, start = now()) {
      write(ops.nudgedTo(start, nowHeld(), i, axis, v));
    },
    setHeldMean(axis: "l" | "c", v: number) {
      write(ops.setHeldMean(now(), nowHeld(), axis, v));
    },
    /** a keyframe held alone as a hex: typed, a step of its own; picked, part of the picker's gesture */
    setHex(hex: string, alone = true): boolean {
      const i = state.lead();
      const next = i >= 0 ? hexKeyframe(now(), i, hex) : null;
      if (!next) return false;
      write(next, alone);
      return true;
    },
    setLightnessEnds: (a: number, b: number) => write(ops.withLightnessEnds(now(), a, b)),
    shiftLightness: (by: number) => {
      const next = ops.lightnessShifted(now(), by);
      if (next !== now()) write(next);
    },
    setChromaPeak: (v: number) => write(shapes.chroma(now(), v), false, true),
    setHueStart: (wheel: number) => write(ops.hueRotated(now(), wheel)),
    setHeldHue: (wheel: number) => write(ops.heldHueTo(now(), nowHeld(), wheel)),
    setTravel: (v: number) => write(shapes.travel(now(), v), false, true),
    setSpanTravel: (v: number) =>
      write(ops.withSpanTravel(now(), ops.travelSpan(nowHeld(), untrack(K)), v)),

    /* the presses */
    /** a palette put in whole: a step of its own (a figure's Reset), or part of the gesture under way. With a view it is
        drawn so, and an undo gives back how the one before was drawn */
    set: (next: Palette, alone = true, view?: Look & Pick<View, "steps">) =>
      write(next, alone, false, view),
    addKeyframe() {
      const next = addKeyframe(now(), nowHeld());
      if (!next) return;
      write(next.palette, true);
      setHold(next.held);
    },
    removeKeyframes() {
      const next = removeKeyframes(now(), nowHeld());
      if (!next) return;
      write(next.palette, true);
      setHold(next.held);
    },
    straighten() {
      if (!ops.canStraighten(now(), nowHeld())) return;
      write(ops.straightened(now(), nowHeld()), true);
      if (!own) toast(t("Lightness straightened."));
    },
    reverse: turning(() => {
      if (!ops.canReverse(nowHeld())) return;
      write(ops.reversed(now(), nowHeld()), true);
    }),
    invert: turning(() => write(ops.inverted(now(), nowHeld()), true)),
    toggleLock: (k: Lock) =>
      setLocks(l => ops.toggledLocks(l, ops.isPartial(nowHeld(), untrack(K)), k)),
    /** Random keeps the keyframe count. A partial hold keeps its keyframes held for the next roll; a new palette lets
        them go, since the keyframes held are not the ones now on screen. */
    random: turning(() => {
      const kept = untrack(locks);
      if (!ops.canRandom(kept, ops.isPartial(nowHeld(), untrack(K)))) return;
      const next = ops.rolled(now(), nowHeld(), kept);
      if (!next.kept) setHold([]);
      write(next.palette, true);
    }),

    /* the undo: a page's walks the palette's edits with the page's steps (app/undo.ts), a figure's its own alone */
    canUndo: own ? tracked(edits.canUndo) : () => nextUndo() !== null,
    canRedo: own ? tracked(edits.canRedo) : () => nextRedo() !== null,
    undo: turning(own ? edits.undo : () => void undoPage()),
    redo: turning(own ? edits.redo : () => void redoPage()),
    /** when a press last turned the palette into another at once */
    turnedAt: () => turned,
    /** the palette an undo would bring back, for a hover to show; none when it takes back a step, which is no palette */
    undoValue: tracked(() => (own || nextUndo() === "edit" ? decoded(edits.undoValue()) : null)),
    redoValue: tracked(() => (own || nextRedo() === "edit" ? decoded(edits.redoValue()) : null)),
    snapshot: (): EditsSnapshot => edits.snapshot(),

    /* the view */
    setStyle(s: Style) {
      markSet("style");
      setStyle(s);
      remember({ style: s, effect: null });
    },
    setSteps(n: number) {
      markSet("steps");
      setSteps(ops.clampSteps(n, untrack(K)));
      /* the tab's count is the reader's, whatever this palette's keyframes raise it to */
      remember({ steps: clamp(Math.round(n) || STEPS_MIN, STEPS_MIN, STEPS_MAX) });
    },
    setAngle(a: number) {
      markSet("angle");
      const angle = clamp(Math.round(a) || 0, 0, 360);
      setAngle(angle);
      remember({ angle });
    },
    /** The soft and the grain, 0 for none: the reader's for the tab, as the lists draw them too. */
    setSoft(n: number) {
      const soft = clamp(Math.round(n) || 0, 0, SOFT_MAX);
      setSoft(soft);
      remember({ soft });
    },
    setGrain(n: number) {
      const grain = clamp(Math.round(n) || 0, 0, GRAIN_MAX);
      setGrain(grain);
      remember({ grain });
    },
    /** Whether the soft or the grain is not what the page opened with, which Reset gives back. */
    finishChanged: () => soft() !== finishOpened.soft || grain() !== finishOpened.grain,
    /** Parts of the view let go (all three with none named): as the page opened, steps kept to the keyframes, and
        the tab given back what it remembered then. */
    letViewGo(...parts: (keyof Opened["set"])[]) {
      const was = untrack(opened);
      /* the whole view let go: the effect too, and the soft and the grain, as the page opened with them */
      if (!parts.length) {
        effects.reset();
        setSoft(finishOpened.soft);
        setGrain(finishOpened.grain);
        remember({ soft: finishOpened.soft, grain: finishOpened.grain });
      }
      const all = parts.length ? parts : (["style", "steps", "angle"] as const);
      if (all.includes("style")) setStyle(was.style);
      if (all.includes("steps")) setSteps(ops.clampSteps(was.steps, untrack(K)));
      if (all.includes("angle")) setAngle(was.angle);
      setOpened(o => ({
        ...o,
        set: Object.fromEntries(
          Object.entries(o.set).map(([k, v]) => [k, all.includes(k as never) ? false : v])
        ) as Opened["set"]
      }));
      if (was.chosen)
        remember({
          ...Object.fromEntries(all.map(part => [part, was.chosen?.[part]])),
          /* and the effect the tab had: one picked here would otherwise stay the lists' after the page let it go */
          ...(parts.length ? {} : { effect: was.chosen.effect ?? null })
        } as Partial<ListView>);
    },
    /** The size is the reader's for the tab too: the palette opened next stands at it. */
    setSize(next: SizeChoice | null) {
      const clamped = next && clampSize(next);
      const size = clamped && sizeParam(clamped) ? clamped : null;
      setSize(size);
      remember({ size });
    },
    /** The page's own palette at an address that says something else of it: the selection opened over it or closed,
        or the size its column set. The palette's undo and what the page opened with stay. */
    take,
    /** Another address landed (Back, Forward, a link, a pasted address): its palette, view and locks, the undo its
        entry kept, and nothing held, since the keyframes held are not these. */
    arrive(page: SeedPage, kept?: { edits?: unknown; opened?: unknown }) {
      setHold([]);
      setPeek(null);
      shapes.forget();
      setPalette(page.palette);
      take(page);
      finishOpened = { soft: page.view.soft ?? 0, grain: page.view.grain ?? 0 };
      effects.arrive(page.effect ?? null, page.styled ?? false);
      setOpened(openedOf(page, kept?.opened));
      setOpenedSeed(seedIn(kept?.edits) ?? page.seed);
      edits.begin(stepOf(page.seed, page.view.steps, page.view.steps), kept?.edits);
    },
    /** The undo as the page's history entry keeps it, with the palette the page opened on, and the view it opened
        with. */
    entry: () => ({
      edits: { ...edits.snapshot(), opened: untrack(openedSeed) },
      opened: untrack(opened)
    })
  };
}
export type PaletteEditor = ReturnType<typeof createPaletteEditor>;

const decoded = (value: string | null) => (value ? decodePalette(partsOf(value).seed) : null);
/** The palette an entry's undo says the page opened on, where it names one. Stored browser data is untrusted. */
function seedIn(kept: unknown): string | null {
  const seed = (kept as { opened?: unknown } | null | undefined)?.opened;
  return typeof seed === "string" && SEED_SHAPE.test(seed) && decodePalette(seed) ? seed : null;
}

/** Keyframe `i` as a typed or picked hex: the hue lands on the lap nearest its own, a gray keeps its hue, and the walls
    to its neighbors hold. */
function hexKeyframe(P: Palette, i: number, hex: string): Palette | null {
  const rgb = hexToSrgb(hex);
  const was = P.anchors[i];
  if (!rgb || !was) return null;
  const next = hexAnchor(rgb, was.h);
  const walls = anchorHueWalls(P, i);
  return {
    anchors: P.anchors.map((a, j) =>
      j === i ? { ...next, h: clamp(next.h, walls.lo, walls.hi) } : a
    )
  };
}

/* a part of the view as the tab remembers one: a value, or auto for each palette's own */
const choice = <T>(value: unknown, is: (v: unknown) => v is T): T | "auto" | undefined =>
  value === "auto" || is(value) ? value : undefined;
/* a count of steps or an angle an address could carry */
const within =
  (min: number, max: number) =>
  (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isSteps = within(STEPS_MIN, STEPS_MAX);
const isAngle = within(0, 360);
/* an effect as the tab remembers one, read back as a list's address reads it; none where it reads as no effect */
const effectChoice = (value: unknown): Effect | null | undefined => {
  if (value === null) return null;
  try {
    return readListView(viewParams({ effect: value as Effect })).effect ?? undefined;
  } catch {
    return undefined;
  }
};

/** What a page opened with: the record its entry kept or a card handed it, where it reads as one, else the address's
    own view. Stored browser data is untrusted: a view no address could carry is no record. */
function openedOf(page: SeedPage, kept: unknown): Opened {
  const k = kept as Partial<Opened> | null | undefined;
  const valid =
    !!k &&
    isStyle(k.style) &&
    isSteps(k.steps) &&
    isAngle(k.angle) &&
    !!k.set &&
    typeof k.set === "object";
  const base = valid
    ? {
        style: k.style as Style,
        steps: k.steps as number,
        angle: k.angle as number,
        set: {
          style: k.set?.style === true,
          steps: k.set?.steps === true,
          angle: k.set?.angle === true
        }
      }
    : {
        style: page.view.style,
        steps: page.view.steps,
        angle: page.view.angle,
        set: { style: false, steps: false, angle: false }
      };
  /* What the tab remembered as the page opened. A part a card handed over as set came from the tab's own memory, so
     letting it go here leaves the tab with no choice of it. */
  const tab = rememberedNow();
  const effect = effectChoice(k?.chosen?.effect);
  const chosen = {
    style: choice(k?.chosen?.style, isStyle) ?? (base.set.style ? "auto" : tab.style),
    steps: choice(k?.chosen?.steps, isSteps) ?? (base.set.steps ? "auto" : tab.steps),
    angle: choice(k?.chosen?.angle, isAngle) ?? (base.set.angle ? "auto" : tab.angle),
    effect: effect === undefined ? tab.effect : effect
  };
  /* the angle the page stands at with none set: its own, or 90 while its address plays an effect that stands
     upright (the aurora), whose address then names no angle; one it names is the reader's */
  const auto = page.effect ? effectAutoAngle(page.effect.kind, base.angle) : base.angle;
  /* a view that is no longer what the page opened with was chosen since, here or on a page since */
  return {
    ...base,
    chosen,
    set: {
      style: base.set.style || page.view.style !== base.style,
      steps:
        base.set.steps || page.view.steps !== Math.max(base.steps, page.palette.anchors.length),
      angle: base.set.angle || page.view.angle !== auto
    }
  };
}

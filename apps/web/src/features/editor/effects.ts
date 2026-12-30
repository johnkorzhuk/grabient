/* The effect the editor's picture plays instead of the gradient: none, the fluted glass or the blob, and how each
   plays, kept apart, so a style chosen and then left gives each its settings back as they were. The address says
   which plays and how (engine/effect.ts), and says only that: while an effect plays it carries no steps, and while the
   gradient shows no speed. An address that names no style at all takes the reader's own choice, kept in this browser:
   the fluted glass until the reader picks another. The server, which knows no choice, draws such a page with the glass
   playing, and effectScript hides it before the first paint where this browser chose otherwise; the page takes that up
   as it stands and reads the choice once it is live (`known`). A choice laid over such an
   address is no part of it: the page keeps the address it came at, and with it the title, the description and the
   canonical the server wrote, until the reader picks a style or changes how one plays (`addressed`). In the editor
   the blob always has a shape number, so a drag that recolors the palette keeps the blob it is looking at. */
import {
  blobShapeOf,
  canRoam,
  EFFECT_LOOK,
  EFFECT_PLAY,
  EFFECTS,
  type Effect,
  type EffectKind,
  type EffectLook,
  type EffectSettings,
  effectFps,
  effectLook,
  effectSpeed,
  isEffect,
  SHAPE_MAX,
  sameSettings,
  takesShape
} from "@grabient/engine/effect.ts";
import { createSignal, untrack } from "solid-js";
import { EFFECT_KEY } from "./effect-page.ts";

export type Settings = Record<EffectKind, EffectSettings>;
/** The reader's choice as this browser keeps it. */
interface Kept {
  kind: EffectKind | null;
  settings: Settings;
}
const DEFAULT_SETTINGS: EffectSettings = { ...EFFECT_PLAY, look: EFFECT_LOOK };
/** Each effect's settings, made by `of`. */
const eachKind = (of: (kind: EffectKind) => EffectSettings): Settings =>
  Object.fromEntries(EFFECTS.map(kind => [kind, of(kind)])) as Settings;
const DEFAULT_KEPT: Kept = {
  kind: "glass",
  settings: eachKind(() => DEFAULT_SETTINGS)
};

/** An effect's settings as stored or set: each part in its bounds, its steps those it takes. Stored browser data is
    untrusted. */
const sane = (kind: EffectKind, v: Partial<EffectSettings> | null | undefined): EffectSettings => ({
  speed: effectSpeed(v?.speed ?? 1),
  fps: effectFps(v?.fps),
  ...(canRoam(kind) && v?.roam === true ? { roam: true } : {}),
  look: effectLook(v?.look, kind)
});

function readKept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(EFFECT_KEY) ?? "null") as Partial<Kept> | null;
    if (!k) return DEFAULT_KEPT;
    return {
      kind: k.kind === null ? null : isEffect(k.kind) ? k.kind : "glass",
      settings: eachKind(kind => sane(kind, k.settings?.[kind]))
    };
  } catch {
    return DEFAULT_KEPT;
  }
}

const settingsOf = (effect: Effect): EffectSettings => ({
  speed: effect.speed,
  fps: effect.fps,
  ...(effect.roam ? { roam: true } : {}),
  look: effect.look
});
const sameEffect = (a: Effect | null, b: Effect | null) =>
  a === b || (!!a && !!b && a.kind === b.kind && sameSettings(a, b));

/** A shape number the palette suggests, so a blob first chosen is the same for the same palette. */
export const shapeOf = blobShapeOf;

/** The effects' part of the editor's state (editor.ts): the page's own, or a part's own copy of it (trail.ts). */
export interface EffectState {
  /** the effect playing in the gradient's place, null for none */
  plays: () => EffectKind | null;
  /** each effect's own settings, kept while another style shows */
  ways: () => Settings;
  /** This browser's own choice has been read: what plays is what its reader sees. False on a page the server drew
      until it is live, whose picture says the address alone, and for an address that names no style the glass. */
  known: () => boolean;
}
export interface EffectReaders {
  /** the effect playing with its settings, or null while the gradient shows */
  effect: () => Effect | null;
  kind: () => EffectKind | null;
  settings: (kind: EffectKind) => EffectSettings;
  known: () => boolean;
}
/** What the editor's parts read of the effects. */
export const effectReaders = (at: EffectState): EffectReaders => ({
  kind: at.plays,
  settings: kind => at.ways()[kind],
  known: at.known,
  effect() {
    const kind = at.plays();
    return kind ? { kind, ...at.ways()[kind] } : null;
  }
});

export interface Effects extends EffectReaders {
  state: EffectState;
  /** the reader picks an effect, or the gradient with null */
  choose: (kind: EffectKind | null) => void;
  /** the reader changes how an effect plays */
  set: (kind: EffectKind, part: Partial<Omit<EffectSettings, "look">>) => void;
  /** the reader changes an effect's look: its shape, the blob's frost and ground, the sandstone's steps, the
      dimple's zoom, the aurora's path and its range's ground */
  look: (kind: EffectKind, part: Partial<EffectLook>) => void;
  /** another shape for an effect, other than the one shown; none for one that takes no shape (the aurora's
      menu makes its paths itself, GlassControls.tsx PathFields) */
  shuffle: (kind: EffectKind) => void;
  /** an address landed: the effect it names, or, where it names no style, the reader's own choice */
  arrive: (effect: Effect | null, styled: boolean) => void;
  /** The effect the page's address names: the one playing, but none while that one is the reader's own choice laid
      over an address that named no style, with nothing picked or changed on the page since. A palette's own address
      names no style where it was saved as a gradient, and every reader new to the site, a search engine's renderer
      among them, plays the glass over it: written into the address, the choice renamed the page "… fluted glass
      gradient" after it loaded and counted its colors by the glass's steps, where the server had titled and
      described the palette as it was saved (Google reads a page's title once its scripts have run). */
  addressed: () => Effect | null;
  /** whether the effect differs from the one the page opened with, which Reset gives back */
  changed: () => boolean;
  reset: () => void;
}

/** The effects as an address opened the page, for the palette `seed` names; `own` is a figure's palette, which plays
    none and keeps nothing. `chosen` hears what the reader chooses, an effect or the gradient, which the tab keeps
    for the lists. `sent` is a page the server drew, which starts as the server had it and reads what this browser
    keeps as its address arrives, once it is live (`arrive`). */
export function createEffects(
  start: Effect | null,
  styled: boolean,
  seed: () => string,
  own = false,
  chosen?: (effect: Effect | null) => void,
  sent = false
): Effects {
  let read = !sent;
  const [known, setKnown] = createSignal(read);
  const kept = own ? { ...DEFAULT_KEPT, kind: null } : read ? readKept() : DEFAULT_KEPT;
  /* the blob always has a shape here */
  const shaped = (all: Settings): Settings =>
    all.blob.look.shape === null
      ? {
          ...all,
          blob: { ...all.blob, look: { ...all.blob.look, shape: shapeOf(untrack(seed)) } }
        }
      : all;
  const settled = (state: Kept): Kept =>
    state.kind === "blob" ? { ...state, settings: shaped(state.settings) } : state;
  /* the state as it stands, kept beside the signals: a signal read in the task that wrote it still gives the value
     before the write, and the mark on <html> and this browser's copy must follow the write itself */
  let now: Kept = settled({
    kind: start ? start.kind : styled ? null : kept.kind,
    settings: start ? { ...kept.settings, [start.kind]: settingsOf(start) } : kept.settings
  });
  const [kind, setKind] = createSignal<EffectKind | null>(now.kind);
  const [ways, setWays] = createSignal<Settings>(now.settings);
  const effectOf = (state: Kept): Effect | null =>
    state.kind ? { kind: state.kind, ...state.settings[state.kind] } : null;
  const state: EffectState = { plays: kind, ways, known };
  const readers = effectReaders(state);
  const { effect } = readers;
  let opened = effectOf(now);
  const [openedAt, setOpenedAt] = createSignal(opened);
  /* whether the effect playing is the reader's own choice laid over an address that named no style, which nothing
     on the page has picked or changed since (`addressed`): as the page opened, for Reset to give back, and now */
  let laidOpened = !own && !start && !styled && now.kind !== null;
  const [laid, setLaid] = createSignal(laidOpened);
  /** the reader picked a style or changed how one plays: the address says it from here on */
  const theirs = () => setLaid(false);
  /* the mark on <html> that shows or hides what stands for the reader's choice where an address names no style, the
     first screen's glass and the header's button until the editor holds it (Editor.module.css, Corner.module.css),
     never a glass the editor draws, so a tile's preview of the glass shows over any effect chosen. It is set as a
     document loads (effectScript) and here: an editor a navigation opens marks its own effect at once, since the mark
     is still the page's it came from, and one on a page the server drew once it has read this browser's choice, which
     the script's mark says until then */
  const mark = () => {
    if (own || !read || typeof document === "undefined") return;
    const root = document.documentElement;
    if (now.kind === "glass") delete root.dataset.glass;
    else root.dataset.glass = "off";
  };
  mark();
  /** a new state: the signals, the mark on <html> (the server's glass still answers to it, effectScript) and, where
      the reader made it, this browser's copy follow; a figure's palette plays none and touches neither */
  const commit = (next: Kept, keep = true, told = keep) => {
    now = settled(next);
    setKind(now.kind);
    setWays(now.settings);
    if (own) return;
    mark();
    if (!keep) return;
    try {
      localStorage.setItem(EFFECT_KEY, JSON.stringify(now));
    } catch {}
    if (told) chosen?.(effectOf(now));
  };
  const withSettings = (k: EffectKind, s: EffectSettings): Kept => ({
    ...now,
    settings: { ...now.settings, [k]: s }
  });
  return {
    ...readers,
    state,
    choose(next) {
      theirs();
      commit({ ...now, kind: next });
    },
    set(k, part) {
      theirs();
      commit(withSettings(k, sane(k, { ...now.settings[k], ...part })));
    },
    look(k, part) {
      theirs();
      const s = now.settings[k];
      commit(withSettings(k, sane(k, { ...s, look: { ...s.look, ...part } })));
    },
    shuffle(k) {
      if (!takesShape(k)) return;
      theirs();
      const s = now.settings[k];
      const was = s.look.shape ?? 0;
      let next = was;
      /* 0 is the glass's, the silk's, the rosette's and the papercut's design, which a shuffle leaves for another */
      while (next === was || (k !== "blob" && next === 0))
        next = Math.floor(Math.random() * (SHAPE_MAX + 1));
      commit(withSettings(k, { ...s, look: { ...s.look, shape: next } }));
    },
    /* an address landed: what it names shows, and the reader's own choice stays as it was kept. The first on a page
       the server drew is the page's own, with what this browser keeps of the effects it names none of */
    arrive(next, addressStyled) {
      if (!read) {
        read = true;
        setKnown(true);
        const { settings } = readKept();
        now = {
          ...now,
          settings: next ? { ...settings, [next.kind]: now.settings[next.kind] } : settings
        };
      }
      commit(
        next
          ? sameEffect({ kind: next.kind, ...now.settings[next.kind] }, next)
            ? { ...now, kind: next.kind }
            : { ...withSettings(next.kind, settingsOf(next)), kind: next.kind }
          : addressStyled || own
            ? { ...now, kind: null }
            : readKept(),
        false
      );
      opened = effectOf(now);
      setOpenedAt(opened);
      laidOpened = !own && !next && !addressStyled && now.kind !== null;
      setLaid(laidOpened);
    },
    addressed: () => (laid() ? null : effect()),
    changed: () => !sameEffect(effect(), openedAt()),
    /* the page as it opened, which is no choice of the reader's for the lists, at the address it opened at */
    reset() {
      commit(
        opened
          ? { ...withSettings(opened.kind, settingsOf(opened)), kind: opened.kind }
          : { ...now, kind: null },
        true,
        false
      );
      setLaid(laidOpened);
    }
  };
}

import { decodePalette, encodePalette } from "@grabient/engine/codec.ts";
import {
  blobStillKey,
  type Effect,
  type FxLook,
  fxLookOf,
  fxStillKey,
  isVectorKind,
  readBlobStillKey,
  type VectorKind
} from "@grabient/engine/effect.ts";
import { fxPictureOf } from "@grabient/engine/fx-picture.ts";
import type { readFxStillKey } from "@grabient/engine/fx-still.ts";
import { glassColors, glassStillKey, readStillKey } from "@grabient/engine/glass-colors.ts";
import {
  BLOB_STILL_STYLE,
  blobStillBackground,
  loadBlob,
  serverBlobStill
} from "../editor/blob-draw.ts";
import {
  FX_STILL_STYLE,
  fxStillSteps,
  fxTraceAway,
  loadFx,
  serverFxStill
} from "../editor/fx-draw.ts";
import {
  GLASS_FIELD_STYLE,
  gpuReady,
  gpuStill,
  loadGpuStill,
  loadStill,
  serverField,
  stillField,
  stillUri
} from "../editor/glass-draw.ts";
import { queue, type Step } from "./queue.ts";
import { type HeadStill, STILL } from "./reading.ts";

/* The effects' pictures on a page the server drew, with no component of theirs: an element that shows a still says which
   by its name, and a rule in this document's head paints every element of that name. The server wrote the rules of a
   first screen's; the rest are written here as their cards come near the window, by the same drawing. A fetched page's
   stand in its own head and are told to this one's. So a card, or a page, whose components take its place shows what it
   showed from its first frame: its elements give the same names. The glass's rule paints its colors where they lie, and
   its still is drawn on the GPU into the card's own canvas, as the card's component draws it (editor/GlassArt.tsx). It
   loads with the first page that shows one. */

const SHEETS = {
  glass: { says: "data-glass-still", id: GLASS_FIELD_STYLE },
  blob: { says: "data-blob-still", id: BLOB_STILL_STYLE },
  fx: { says: "data-fx-still", id: FX_STILL_STYLE }
} as const;
type Sheet = keyof typeof SHEETS;

/* what was told here, the latest last, and the most of it a head keeps: past that, the names nothing on the page gives
   go, the ones told longest ago first */
const TOLD_KEPT = 240;
const told = new Map<string, { sheet: Sheet; name: string; rule: CSSRule }>();
/* the names whose picture was asked for, and the glass's told as SVG */
const pictured = new Set<string>();
const svgs = new Set<string>();

const styleOf = (id: string): HTMLStyleElement => {
  const here = document.getElementById(id) as HTMLStyleElement | null;
  if (here) return here;
  const style = document.createElement("style");
  style.id = id;
  style.dataset.key = "";
  document.head.append(style);
  return style;
};
/** Paints every element that gives a still's name, over what the head painted it with before. */
function tell(sheet: Sheet, name: string, paint: string): void {
  const { id, says } = SHEETS[sheet];
  const said = `${sheet} ${name}`;
  untell(said);
  const style = styleOf(id);
  const { cssRules } = style.sheet!;
  const at = style.sheet!.insertRule(`[${says}="${name}"]{background:${paint}}`, cssRules.length);
  if (!namesIn(style).includes(name)) style.dataset.key = [...namesIn(style), name].join(" ");
  told.set(said, { sheet, name, rule: cssRules[at]! });
  if (told.size <= TOLD_KEPT) return;
  for (const [old, one] of told) {
    if (told.size <= TOLD_KEPT) return;
    if (document.querySelector(`[${SHEETS[one.sheet].says}="${one.name}"]`)) continue;
    untell(old);
    const from = styleOf(SHEETS[one.sheet].id);
    from.dataset.key = namesIn(from)
      .filter(kept => kept !== one.name)
      .join(" ");
    pictured.delete(one.name);
    svgs.delete(one.name);
  }
}
const namesIn = (style: HTMLElement) => (style.dataset.key ?? "").split(" ").filter(Boolean);
function untell(said: string): void {
  const was = told.get(said);
  if (!was) return;
  const { sheet } = styleOf(SHEETS[was.sheet].id);
  const at = [...sheet!.cssRules].indexOf(was.rule);
  if (at >= 0) sheet!.deleteRule(at);
  told.delete(said);
}

/** Tells this document's head the stills a fetched page's head painted, as the page comes to stand here. */
export function tellStills(stills: readonly HeadStill[]): void {
  for (const { sheet: id, name, paint } of stills) {
    const sheet = (Object.keys(SHEETS) as Sheet[]).find(one => SHEETS[one].id === id);
    if (sheet && !document.getElementById(id)?.dataset.key?.split(" ").includes(name))
      tell(sheet, name, paint);
  }
}

/* one that shows already, or that nothing here draws */
const SHOWS: Step = () => true;
interface Asks {
  /** what the still waits for has come: it is asked for again */
  again: () => void;
  /** what it waits for is let go by this, where the page no longer needs the still */
  waits: (leave: () => void) => void;
}

/* the drawing codes that have come */
const here = new Set<Sheet>();
/** Whether a drawing's code has come; `again` is told once it has. */
function has(sheet: Sheet, load: () => Promise<unknown>, again: () => void): boolean {
  if (here.has(sheet)) return true;
  void load().then(
    () => {
      here.add(sheet);
      again();
    },
    () => {}
  );
  return false;
}

/* how each kind's still is drawn, from its name: null while what it waits for is on its way */
const blobStep = (name: string, { again }: Asks): Step | null => {
  const named = serverBlobStill(name) ? null : readBlobStillKey(name);
  const P = named && decodePalette(named.seed);
  if (!named || !P) return SHOWS;
  if (!has("blob", loadBlob, again)) return null;
  return () => {
    const paint = blobStillBackground(P, { speed: 1, fps: 0, look: named.look });
    if (paint && !serverBlobStill(name)) tell("blob", name, paint);
    return true;
  };
};

/* A still the server draws as a picture too (engine/fx-picture.ts: the aurora's, as designed) takes that in its place
   once it has loaded, asked for once. Its name says all of it, so no drawing code comes for it. */
const PICTURED = /^([a-z]+)\|([\w-]+)\|90\|(?:\|(#[0-9a-f]+))?$/;
function askPicture(name: string): void {
  const [, kind, seed, bg = null] = PICTURED.exec(name) ?? [];
  if (!kind || !seed || pictured.has(name)) return;
  const look: FxLook = { angle: 90, shape: null, steps: null, zoom: null, path: null, bg };
  const picture = fxPictureOf(kind as VectorKind, seed, look);
  if (!picture || fxStillKey(kind as VectorKind, seed, look) !== name) return;
  pictured.add(name);
  const image = new Image();
  image.onload = () => tell("fx", name, picture.paint);
  // one that does not load leaves the still that shows
  image.src = picture.address;
}
let readName: typeof readFxStillKey | null = null;
const loadVectors = () =>
  Promise.all([loadFx(), import("@grabient/engine/fx-still.ts")]).then(([, engine]) => {
    readName = engine.readFxStillKey;
  });
const fxStep = (name: string, { again, waits }: Asks): Step | null => {
  askPicture(name);
  if (serverFxStill(name)) return SHOWS;
  if (!has("fx", loadVectors, again)) return null;
  const named = readName!(name);
  const P = named && decodePalette(named.seed);
  if (!named || !P) return SHOWS;
  /* the part a worker takes (the strings' threads at a view none has traced yet) comes before the steps */
  const leave = fxTraceAway(named.kind, P, named.look, again);
  if (leave) {
    waits(leave);
    return null;
  }
  const steps = fxStillSteps(named.kind, P, named.look);
  return () => {
    const drawn = serverFxStill(name) ? null : steps?.next();
    if (drawn && !drawn.done) return false;
    if (drawn) tell("fx", name, drawn.value);
    return true;
  };
};

/* the GPU draws no still in this browser: each is its SVG */
let svgAlone = false;
/* the box a canvas's still was drawn for */
const boxes = new WeakMap<HTMLElement, string>();
/* a glass still's name read, its shape none where it is the glass as designed, which a card's picture names 0 */
const glassOf = (name: string) => {
  const named = readStillKey(name);
  return named && { ...named, shape: named.shape || null };
};
const svgStep = (name: string, { again }: Asks): Step | null => {
  const named = svgs.has(name) ? null : glassOf(name);
  if (!named) return SHOWS;
  if (!has("glass", loadStill, again)) return null;
  return () => {
    const uri = svgs.has(name) ? null : stillUri(named.colors, named.angle, named.shape);
    if (uri) {
      svgs.add(name);
      tell("glass", name, `url("${uri}") 50% 50% / cover no-repeat`);
    }
    return true;
  };
};
/* the glass's colors where they lie without the ribs, which show until its still is drawn */
const fieldStep = (name: string, { again }: Asks): Step | null => {
  const named = serverField(name) ? null : glassOf(name);
  if (!named) return SHOWS;
  if (!has("glass", loadStill, again)) return null;
  return () => {
    const paint = serverField(name) ? null : stillField(named.colors, named.angle, named.shape);
    if (paint) tell("glass", name, paint);
    return true;
  };
};
const glassStep = (holder: HTMLElement, name: string, asks: Asks): Step | null => {
  const canvas = holder.querySelector("canvas");
  const named = glassOf(name);
  if (!canvas || !named) return SHOWS;
  if (svgAlone) return svgStep(name, asks);
  if (!gpuReady()) {
    // the still fades in over its colors
    canvas.dataset.fades = "";
    void ready("field", name);
    void loadGpuStill(true).then(asks.again, () => {
      svgAlone = true;
      asks.again();
    });
    return null;
  }
  return () => {
    const { width, height } = holder.getBoundingClientRect();
    if (!width || !height) return true;
    const dpr = devicePixelRatio || 1;
    const bitmap = gpuStill(named.colors, named.angle, named.shape, width * dpr, height * dpr);
    if (bitmap) {
      canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(bitmap);
      canvas.dataset.painted = "";
      boxes.set(holder, `${width} ${height}`);
    } else {
      svgAlone = true;
      asks.again();
    }
    return true;
  };
};
const stepOf = (holder: HTMLElement, asks: Asks): Step | null => {
  const { glassStill, blobStill, fxStill } = holder.dataset;
  if (glassStill !== undefined) return glassStep(holder, glassStill, asks);
  if (blobStill !== undefined) return blobStep(blobStill, asks);
  return fxStill === undefined ? SHOWS : fxStep(fxStill, asks);
};

/** How long the window rests before a glass still is drawn for another box. */
const RESIZED_MS = 150;

const NAMED = { blob: blobStep, fx: fxStep, field: fieldStep, svg: svgStep };
/* a still drawn by its name alone, whatever shows it, before the ones that wait unless it is not `first`: done once it is
   told */
const ready = (kind: keyof typeof NAMED, name: string, first = true): Promise<void> =>
  new Promise(done => {
    const take = () => {
      const step = NAMED[kind](name, { again: take, waits: () => {} });
      if (step === SHOWS) done();
      else if (step) queue({ step, wanted: () => true, done }, first);
    };
    take();
  });

/* the glass's: the GPU made ready, which draws a card's still as the card comes, and its SVG where there is none */
let tried = false;
async function readyGlass(
  colors: readonly string[],
  angle: number,
  shape: number | null,
  first: boolean
) {
  await loadGpuStill(true).catch(() => {
    svgAlone = true;
  });
  if (!tried && !svgAlone) svgAlone = !gpuStill(colors, angle, shape, 1, 1);
  tried = true;
  return ready(svgAlone ? "svg" : "field", glassStillKey(colors, angle, shape), first);
}

/** How long the cards about to stand wait for their stills at most. */
const READY_MS = 1500;
/** Draws the stills that cards about to stand will show, each under the name its card gives it (editor/EffectArt.tsx), so
    none on screen (`seen`) stands empty: done once those are told, or after a while. The others are drawn after them,
    and are on their cards as soon as each is told. */
export function readyStills(
  cards: readonly { seed: string; plays: Effect; angle: number; seen: boolean }[]
): Promise<unknown> {
  const told = cards.map(({ seed, plays: { kind, look }, angle, seen }) => {
    const P = decodePalette(seed);
    if (!P) return null;
    const code = encodePalette(P);
    const drawn =
      kind === "glass"
        ? readyGlass(glassColors(P), angle, look.shape, seen)
        : isVectorKind(kind)
          ? ready("fx", fxStillKey(kind, code, fxLookOf(look, angle)), seen)
          : ready("blob", blobStillKey(code, look), seen);
    return seen ? drawn : null;
  });
  return Promise.race([Promise.all(told), new Promise(late => setTimeout(late, READY_MS))]);
}

export interface Stills {
  /** cards that joined the page */
  add: (nodes: Iterable<Node>) => void;
  /** the page goes: no more is drawn, and its canvases give their pictures back */
  end: () => void;
}

/** Keeps the effects' stills on a page drawn, those within a screen of the window, the window's own first, whatever of
    the page a component has taken since. */
export function drawStills(host: HTMLElement): Stills {
  const near = new Set<HTMLElement>();
  const waiting = new Map<HTMLElement, () => void>();
  let gone = false;
  const asksOf = (holder: HTMLElement): Asks => ({
    again: () => {
      waiting.delete(holder);
      if (!gone && near.has(holder)) take(holder);
    },
    waits: leave => waiting.set(holder, leave)
  });
  const take = (holder: HTMLElement, box = holder.getBoundingClientRect()) => {
    const step = stepOf(holder, asksOf(holder));
    if (step && step !== SHOWS)
      queue(
        { step, wanted: () => !gone && near.has(holder) },
        box.bottom > 0 && box.top < innerHeight
      );
  };
  /* the GPU's still goes back with the card out of reach, and is drawn again as it comes near */
  const clear = (holder: HTMLElement) => {
    const canvas = holder.querySelector<HTMLCanvasElement>("canvas[data-painted]");
    canvas?.getContext("bitmaprenderer")?.transferFromImageBitmap(null);
    if (canvas) delete canvas.dataset.painted;
  };
  const watch = new IntersectionObserver(
    entries => {
      for (const { target, isIntersecting, boundingClientRect } of entries) {
        const holder = target as HTMLElement;
        if (isIntersecting === near.has(holder)) continue;
        if (isIntersecting) {
          near.add(holder);
          take(holder, boundingClientRect);
          continue;
        }
        near.delete(holder);
        waiting.get(holder)?.();
        waiting.delete(holder);
        clear(holder);
      }
    },
    { rootMargin: "100% 0px" }
  );
  const add = (nodes: Iterable<Node>) => {
    for (const node of nodes) {
      if (!(node instanceof HTMLElement)) continue;
      for (const holder of node.querySelectorAll<HTMLElement>(STILL)) watch.observe(holder);
    }
  };
  add([host]);
  /* a page returned to, whose canvases gave their pictures back, has the window's in the first frame it is drawn in,
     once the router has put it at its depth */
  const first = requestAnimationFrame(() => {
    if (!gpuReady()) return;
    for (const holder of host.querySelectorAll<HTMLElement>("[data-glass-still]")) {
      const { top, bottom, width } = holder.getBoundingClientRect();
      if (!width || bottom <= 0 || top >= innerHeight) continue;
      near.add(holder);
      stepOf(holder, asksOf(holder))?.();
    }
  });
  /* a still drawn for another box would be stretched to this one */
  let rest: ReturnType<typeof setTimeout> | undefined;
  const resized = () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      for (const holder of near) {
        const box = holder.getBoundingClientRect();
        const was = boxes.get(holder);
        if (was && was !== `${box.width} ${box.height}`) take(holder, box);
      }
    }, RESIZED_MS);
  };
  addEventListener("resize", resized);
  return {
    add,
    end: () => {
      gone = true;
      watch.disconnect();
      cancelAnimationFrame(first);
      clearTimeout(rest);
      removeEventListener("resize", resized);
      for (const leave of waiting.values()) leave();
      for (const holder of near) clear(holder);
    }
  };
}

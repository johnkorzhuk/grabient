import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readSeedPage } from "./address.ts";
import { createPaletteEditor, type PaletteEditor } from "./editor.ts";
import { trail } from "./trail.ts";

/* A part of the page out of the way of a press reads the editor through a trail: the palette, how it is drawn and what
   is held of it, as they were until its turn comes. */

// the browser's paths: Node resolves Solid's server build, which follows no change, and where isServer is true
vi.mock("solid-js", async () => {
  const { createRequire } = await import("node:module");
  const server = createRequire(import.meta.url).resolve("solid-js");
  return import(/* @vite-ignore */ server.replace(/server((?:\.dev)?\.js)$/, "solid$1"));
});
vi.mock("@solidjs/web", async original => ({
  ...(await original<typeof import("@solidjs/web")>()),
  isServer: false
}));
/* the turns asked for, taken when the test says so */
const turns = vi.hoisted(() => [] as (() => void)[]);
vi.mock("@grabient/ui/turns.ts", () => ({
  inTurn: (piece: () => void) => {
    turns.push(piece);
    return () => {};
  }
}));
const turn = () => {
  for (const piece of turns.splice(0)) piece();
  flush();
};

const SEED = "kWTATrcQ7MeMxv1MwbbLKq84";

beforeEach(() => {
  const storage = { getItem: () => null, setItem: () => {} };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("document", { documentElement: { dataset: {} } });
  vi.stubGlobal("CSS", { supports: () => false });
  for (const at of ["addEventListener", "removeEventListener"]) vi.stubGlobal(at, () => {});
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {}
  }));
  turns.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** What a part draws from: the palette, its view and what the reader set of it, what is held and read, and what shows. */
const drawn = (e: PaletteEditor) => ({
  seed: e.seed(),
  steps: e.steps(),
  style: e.style(),
  angle: e.angle(),
  set: e.opened().set,
  locks: e.locks(),
  held: e.held(),
  reading: e.reading(),
  stops: e.stops().map(stop => stop.hex),
  keyframes: e.keyframes().map(keyframe => keyframe.hex),
  shown: [e.shownStyle(), e.shownPalette()],
  shownStops: e.shownStops().map(stop => stop.hex),
  shownKeyframes: e.shownKeyframes().map(keyframe => keyframe.hex)
});

/** The editor of a palette's page and a part's view of it, made as a component makes them, and changed as its presses do. */
function opened(query: string, answers: () => boolean) {
  const made = createRoot(dispose => {
    const e = createPaletteEditor(readSeedPage(SEED, new URLSearchParams(query))!);
    return { e, part: trail(e, answers), dispose };
  });
  flush();
  turn();
  return made;
}

test("a part's view keeps the palette and its look until its turn, then has every part of them at once", () => {
  const { e, part, dispose } = opened("style=radialGradient&steps=8", () => false);
  expect(drawn(part)).toEqual(drawn(e));
  const changes: [string, () => void][] = [
    ["another palette", () => e.random()],
    ["an angle", () => e.setAngle(35)],
    ["steps", () => e.setSteps(11)],
    ["a style a tile shows", () => e.peekStyle("angularGradient")],
    ["the tile left", () => e.clearPeek()],
    ["a palette a press would make", () => e.setPeek(e.inverted())],
    ["the press left", () => e.clearPeek()],
    ["the press made", () => e.invert()],
    ["a style", () => e.setStyle("radialSwatches")],
    ["a lock", () => e.toggleLock("h")],
    ["a keyframe held", () => e.pick(1, "one")],
    ["a place read", () => e.setReading(0.5)],
    ["the view let go", () => e.letViewGo()]
  ];
  for (const [what, change] of changes) {
    const before = drawn(part);
    change();
    flush();
    expect(drawn(e), what).not.toEqual(before);
    expect(drawn(part), `${what}, before its turn`).toEqual(before);
    turn();
    expect(drawn(part), `${what}, after it`).toEqual(drawn(e));
  }
  dispose();
});

test("a part that answers a press reads the editor itself, and what it writes goes to the editor", () => {
  const [answers, setAnswers] = createSignal(false);
  const { e, part, dispose } = opened("style=radialGradient&steps=8", answers);
  e.setSteps(11);
  e.setStyle("linearSwatches");
  flush();
  expect([part.steps(), part.style()]).toEqual([8, "radialGradient"]);
  setAnswers(true);
  flush();
  expect(drawn(part)).toEqual(drawn(e));
  part.setStyle("angularGradient");
  part.setAngle(35);
  flush();
  expect([e.style(), e.angle(), part.style()]).toEqual(["angularGradient", 35, "angularGradient"]);
  dispose();
});

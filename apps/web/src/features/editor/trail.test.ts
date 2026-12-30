import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readSeedPage } from "./address.ts";
import { createPaletteEditor, type PaletteEditor } from "./editor.ts";
import { trail } from "./trail.ts";

/* A part of the page out of the way of a press reads the editor through a trail: the palette and its whole look, as
   they were until its turn comes. */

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

/** What a part draws from: the palette, its view, its finish and the effect it plays with each of its settings. */
const drawn = (e: PaletteEditor) => ({
  seed: e.seed(),
  steps: e.steps(),
  style: e.style(),
  angle: e.angle(),
  upright: e.angleIn("aurora"),
  set: e.opened().set,
  soft: [e.soft(), e.softIn("blob"), e.softIn(e.effects.kind())],
  grain: e.grain(),
  effect: e.effect(),
  kept: e.effects.settings("glass"),
  known: e.effects.known(),
  shown: [e.shownEffect(), e.shownStyle()],
  taken: e.stopsTaken().map(stop => stop.hex)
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

test("a part's view keeps the palette and its whole look until its turn, then has every part of them at once", () => {
  const { e, part, dispose } = opened("style=silk&soft=20", () => false);
  expect(drawn(part)).toEqual(drawn(e));
  const changes: [string, () => void][] = [
    ["another palette", () => e.random()],
    ["soft", () => e.setSoft(45)],
    ["grain", () => e.setGrain(30)],
    ["an angle", () => e.setAngle(35)],
    ["steps", () => e.setSteps(11)],
    ["the effect's pace", () => e.effects.set("silk", { speed: 2 })],
    ["the effect's look", () => e.effects.look("silk", { shape: 7 })],
    ["the settings of an effect that rests", () => e.effects.look("glass", { shape: 12 })],
    ["another effect", () => e.effects.choose("aurora")],
    ["an effect a tile shows", () => e.peekEffect("blob")],
    ["the gradient", () => e.effects.choose(null)],
    ["a style", () => e.setStyle("radialSwatches")],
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
  const { e, part, dispose } = opened("style=glass", answers);
  e.setSoft(25);
  e.effects.choose("silk");
  flush();
  expect([part.soft(), part.effects.kind()]).toEqual([0, "glass"]);
  setAnswers(true);
  flush();
  expect(drawn(part)).toEqual(drawn(e));
  part.effects.choose("rosette");
  part.setGrain(8);
  flush();
  expect([e.effects.kind(), e.grain(), part.effects.kind()]).toEqual(["rosette", 8, "rosette"]);
  dispose();
});

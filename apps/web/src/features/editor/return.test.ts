import { createRoot, flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createReturn } from "./return.ts";

/* The way back to a palette's page: on it from the landing until the page stands where its reader left it, a step on
   each time the page grows, and off it as soon as the reader moves. */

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
const turns = vi.hoisted(() => new Set<() => void>());
vi.mock("@grabient/ui/turns.ts", () => ({
  inTurn: (piece: () => void) => {
    turns.add(piece);
    return () => turns.delete(piece);
  }
}));
/* how far down the router says the entry on screen was left */
const kept = vi.hoisted(() => ({ depth: undefined as number | undefined }));
vi.mock("@tanstack/solid-router", () => ({
  useElementScrollRestoration: () =>
    kept.depth === undefined ? undefined : { scrollX: 0, scrollY: kept.depth }
}));
const turn = () => {
  const pieces = [...turns];
  turns.clear();
  for (const piece of pieces) piece();
  flush();
};

/* a window 900 pixels tall over a page of some height, which goes no further down than the page's end */
let height = 0;
const heard = new Map<string, () => void>();
const scroll = (top: number) => {
  const to = Math.max(0, Math.min(top, height - 900));
  if (to === scrollY) return;
  vi.stubGlobal("scrollY", to);
  heard.get("scroll")?.();
};

beforeEach(() => {
  vi.useFakeTimers();
  turns.clear();
  heard.clear();
  kept.depth = undefined;
  height = 1600;
  vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal("scrollTo", ({ top }: { top: number }) => scroll(top));
  vi.stubGlobal("addEventListener", (type: string, hear: () => void) => heard.set(type, hear));
  vi.stubGlobal("removeEventListener", (type: string) => heard.delete(type));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function opened(depth?: number) {
  kept.depth = depth;
  const made = createRoot(dispose => ({ ...createReturn(), dispose }));
  flush();
  return made;
}

test("a page opened anew, or left at its first screen, is on no way back", () => {
  for (const depth of [undefined, 0, 400]) {
    const { returning, grown, dispose } = opened(depth);
    expect(returning()).toBe(false);
    height = 5000;
    grown();
    expect(scrollY).toBe(0);
    dispose();
  }
});

test("a page as tall as it was left is there with its landing, before the router's own scroll", async () => {
  height = 5000;
  const { returning, landed, dispose } = opened();
  scroll(3600);
  kept.depth = 2700;
  landed();
  await Promise.resolve();
  flush();
  expect([returning(), scrollY]).toEqual([true, 2700]);
  scroll(2700);
  turn();
  expect(returning()).toBe(false);
  // another palette opened from it starts at its top, on no way anywhere
  kept.depth = undefined;
  landed();
  flush();
  expect(returning()).toBe(false);
  dispose();
});

test("a page that comes back short goes on as it grows, and is there once it stands where it was left", () => {
  const { returning, grown, dispose } = opened(2700);
  scroll(2700);
  turn();
  expect([returning(), scrollY]).toEqual([true, 700]);
  height = 2800;
  grown();
  turn();
  expect([returning(), scrollY]).toEqual([true, 1900]);
  height = 4300;
  grown();
  turn();
  expect([returning(), scrollY]).toEqual([false, 2700]);
  // it is its reader's from then on
  scroll(100);
  height = 5000;
  grown();
  expect(scrollY).toBe(100);
  dispose();
});

test("a reader who moves meanwhile stays where they are", () => {
  for (const move of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    height = 1600;
    vi.stubGlobal("scrollY", 0);
    const { returning, grown, dispose } = opened(2700);
    grown();
    heard.get(move)?.();
    flush();
    expect(returning(), move).toBe(false);
    height = 4300;
    grown();
    expect(scrollY, move).toBe(700);
    dispose();
  }
  // by the scrollbar, which no event but the scroll tells
  height = 1600;
  vi.stubGlobal("scrollY", 0);
  const { returning, grown, dispose } = opened(2700);
  grown();
  scroll(300);
  height = 4300;
  grown();
  flush();
  expect([returning(), scrollY]).toEqual([false, 300]);
  dispose();
});

test("a page that never grows gives up its way back", () => {
  const { returning, dispose } = opened(2700);
  vi.advanceTimersByTime(9_999);
  flush();
  expect(returning()).toBe(true);
  vi.advanceTimersByTime(1);
  flush();
  expect(returning()).toBe(false);
  dispose();
});

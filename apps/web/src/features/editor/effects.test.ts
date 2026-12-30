import { flush } from "solid-js";
import { afterEach, beforeEach, expect, test } from "vitest";
import { EFFECT_KEY } from "./effect-page.ts";
import { createEffects } from "./effects.ts";
import { stillWanted } from "./glass-draw.ts";

const SEED = "kWTATrcQ7MeMxv1MwbbLKq84";
const store = new Map<string, string>();
const root = { dataset: {} as DOMStringMap };
const kept = () => JSON.parse(store.get(EFFECT_KEY) ?? "null");

beforeEach(() => {
  store.clear();
  root.dataset = {};
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v)
    },
    document: { documentElement: root }
  });
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, "localStorage");
  Reflect.deleteProperty(globalThis, "document");
});

test("a choice marks the page and is kept at once, not one change late", () => {
  const fx = createEffects(null, true, () => SEED);
  fx.choose("glass");
  expect(root.dataset.glass).toBeUndefined();
  expect(kept().kind).toBe("glass");
  fx.choose("blob");
  expect(root.dataset.glass).toBe("off");
  expect(kept().kind).toBe("blob");
  expect(kept().settings.blob.look.shape).toEqual(expect.any(Number));
  fx.set("blob", { speed: 2 });
  expect(kept().settings.blob.speed).toBe(2);
  fx.look("blob", { frost: 0.5, bg: "#10101480" });
  expect(kept().settings.blob.look).toMatchObject({ frost: 0.5, bg: "#10101480" });
  // the glass keeps a shape of its own, which the blob's leaves as it is
  fx.look("glass", { shape: 12 });
  expect(kept().settings.glass.look.shape).toBe(12);
  expect(kept().settings.blob.look.shape).not.toBe(12);
  fx.choose(null);
  expect(root.dataset.glass).toBe("off");
  expect(kept().kind).toBeNull();
});

test("an editor a navigation opens marks its own effect over the mark the page before left", () => {
  const look = { shape: null, frost: 1, bg: null, steps: null, zoom: null, path: null };
  // a page whose address named no style hid the glass for a reader who chose the gradient
  root.dataset.glass = "off";
  createEffects({ kind: "glass", speed: 1, fps: 60, look }, true, () => SEED);
  expect(root.dataset.glass).toBeUndefined();
  createEffects({ kind: "blob", speed: 1, fps: 60, look }, true, () => SEED);
  expect(root.dataset.glass).toBe("off");
  // an address that names no style opens on the reader's choice, the glass until another is kept
  createEffects(null, false, () => SEED);
  expect(root.dataset.glass).toBeUndefined();
  // a figure's palette plays none and leaves the page's mark as it is
  root.dataset.glass = "off";
  createEffects({ kind: "glass", speed: 1, fps: 60, look }, true, () => SEED, true);
  expect(root.dataset.glass).toBe("off");
  expect(kept()).toBeNull();
});

test("a page the server drew plays what the server had until it arrives, and only then this browser's own choice, which marks the page", () => {
  const look = { shape: null, frost: 1, bg: null, steps: null, zoom: null, path: null };
  const settings = { glass: { speed: 0.5, fps: 60, look }, silk: { speed: 2, fps: 60, look } };
  store.set(EFFECT_KEY, JSON.stringify({ kind: "silk", settings }));
  // the head's script marked it before the first paint, and the glass the server drew stays hidden till the choice is known
  root.dataset.glass = "off";
  const sent = createEffects(null, false, () => SEED, false, undefined, true);
  expect([sent.kind(), sent.settings("glass").speed, sent.known()]).toEqual(["glass", 1, false]);
  expect(sent.addressed()).toBeNull();
  expect(root.dataset.glass).toBe("off");
  sent.arrive(null, false);
  flush();
  expect([sent.kind(), sent.settings("silk").speed, sent.known()]).toEqual(["silk", 2, true]);
  expect(sent.addressed()).toBeNull();
  expect(root.dataset.glass).toBe("off");
  // an effect the address names plays as the address says, and the others as this browser keeps them
  const named = { kind: "glass", speed: 1, fps: 60, look: { ...look, shape: 7 } } as const;
  const page = createEffects(named, true, () => SEED, false, undefined, true);
  const before = page.settings("glass");
  page.arrive(named, true);
  flush();
  expect(page.effect()).toEqual(named);
  expect(page.settings("glass")).toBe(before);
  expect(page.settings("silk").speed).toBe(2);
  expect(root.dataset.glass).toBeUndefined();
  expect(page.changed()).toBe(false);
});

test("a navigation asks the address it goes to whether its editor draws the glass's still", () => {
  let booting = false;
  Object.assign(root, { hasAttribute: () => booting });
  expect(stillWanted("?style=glass&angle=135")).toBe(true);
  expect(stillWanted("?style=blob")).toBe(false);
  expect(stillWanted("?style=linearGradient&steps=5")).toBe(false);
  // no style: the reader's choice, the glass until another is kept, and a kind this build doesn't know plays the glass
  expect(stillWanted("")).toBe(true);
  for (const [kind, glass] of [
    ["glass", true],
    ["silk", false],
    [null, false],
    ["tinsel", true]
  ] as const) {
    store.set(EFFECT_KEY, JSON.stringify({ kind, settings: {} }));
    expect(stillWanted("?steps=7"), String(kind)).toBe(glass);
  }
  store.set(EFFECT_KEY, "{not json");
  expect(stillWanted("")).toBe(true);
  // the page's first screen still shows the server's still
  booting = true;
  expect(stillWanted("?style=glass")).toBe(false);
});

test("an address that lands shows its effect and leaves the reader's own choice as kept", () => {
  const fx = createEffects(null, true, () => SEED);
  fx.choose("blob");
  fx.arrive({ kind: "glass", speed: 1, fps: 60, look: kept().settings.blob.look }, true);
  expect(root.dataset.glass).toBeUndefined();
  expect(kept().kind).toBe("blob");
  expect(fx.changed()).toBe(false);
});

test("Reset gives back the effect the page opened with, marked and kept", () => {
  const fx = createEffects(
    {
      kind: "glass",
      speed: 1,
      fps: 60,
      look: { frost: 1, shape: null, bg: null, steps: null, zoom: null, path: null }
    },
    true,
    () => SEED
  );
  fx.choose("blob");
  fx.reset();
  expect(root.dataset.glass).toBeUndefined();
  expect(kept().kind).toBe("glass");
});

test("a figure's palette plays none, and neither marks the page nor keeps anything", () => {
  const fx = createEffects(null, false, () => SEED, true);
  fx.arrive(null, false);
  expect(root.dataset.glass).toBeUndefined();
  expect(store.size).toBe(0);
});

test("a new shape is never the one shown, never the glass as designed, and at most 999", () => {
  const fx = createEffects(null, true, () => SEED);
  for (let i = 0; i < 20; i++) {
    const was = fx.settings("glass").look.shape;
    fx.shuffle("glass");
    const now = fx.settings("glass").look.shape;
    expect(now).not.toBe(was);
    expect(now).not.toBe(0);
    expect(now).not.toBeNull();
    expect(now).toBeLessThanOrEqual(999);
  }
  fx.choose("blob");
  const blob = fx.settings("blob").look.shape;
  fx.shuffle("blob");
  expect(fx.settings("blob").look.shape).not.toBe(blob);
  expect(fx.settings("blob").look.shape).toBeLessThanOrEqual(999);
});

test("frames a second are 60 unless set, and keep within 1 to 120", () => {
  const fx = createEffects(null, true, () => SEED);
  expect(fx.settings("glass").fps).toBe(60);
  fx.set("glass", { fps: 500 });
  expect(fx.settings("glass").fps).toBe(120);
  fx.set("glass", { fps: 24 });
  expect(kept().settings.glass.fps).toBe(24);
});

test("the reader's choices are told for the lists, an address landing and Reset are not", () => {
  const told: unknown[] = [];
  const fx = createEffects(
    null,
    true,
    () => SEED,
    false,
    effect => told.push(effect?.kind ?? null)
  );
  fx.choose("glass");
  fx.set("glass", { speed: 0.5 });
  fx.arrive(
    {
      kind: "blob",
      speed: 1,
      fps: 60,
      look: { shape: 3, frost: 1, bg: null, steps: null, zoom: null, path: null }
    },
    true
  );
  fx.reset();
  fx.choose(null);
  expect(told).toEqual(["glass", "glass", null]);
});

test("the reader's choice laid over an address that names no style is no part of the address until they pick or change something", () => {
  const look = { shape: null, frost: 1, bg: null, steps: null, zoom: null, path: null };
  const glass = { kind: "glass", speed: 1, fps: 60, look } as const;
  // a first visit, a search engine's renderer among them: the glass plays, and the address goes on naming no style
  const fx = createEffects(null, false, () => SEED);
  expect(fx.kind()).toBe("glass");
  expect(fx.addressed()).toBeNull();
  expect(fx.changed()).toBe(false);
  // changing how it plays is the reader's own: the address says it from here on
  fx.set("glass", { speed: 2 });
  flush();
  expect(fx.addressed()).toMatchObject({ kind: "glass", speed: 2 });
  // Reset gives the page back as it opened, at the address it opened at
  fx.reset();
  flush();
  expect(fx.kind()).toBe("glass");
  expect(fx.addressed()).toBeNull();
  // a press on the style that already plays is a pick too
  fx.choose("glass");
  flush();
  expect(fx.addressed()).toMatchObject({ kind: "glass" });
  // and so is a new shape, or another look
  for (const change of [
    (made: ReturnType<typeof createEffects>) => made.shuffle("glass"),
    (made: ReturnType<typeof createEffects>) => made.look("glass", { shape: 12 })
  ]) {
    const made = createEffects(null, false, () => SEED);
    change(made);
    flush();
    expect(made.addressed()).toMatchObject({ kind: "glass" });
  }
  // the gradient picked: none plays, and none is named
  fx.choose(null);
  flush();
  expect(fx.addressed()).toBeNull();

  // an address that names an effect, or a style, says what plays as before
  const named = createEffects({ ...glass, kind: "blob" }, true, () => SEED);
  expect(named.addressed()).toMatchObject({ kind: "blob" });
  expect(createEffects(null, true, () => SEED).addressed()).toBeNull();
  // another address lands in the same editor: one naming no style is laid over again, one naming the glass is its own
  store.clear();
  named.arrive(null, false);
  flush();
  expect(named.kind()).toBe("glass");
  expect(named.addressed()).toBeNull();
  named.arrive(glass, true);
  flush();
  expect(named.addressed()).toMatchObject({ kind: "glass" });

  // a choice the reader kept before is laid the same way, whatever it is
  store.set(EFFECT_KEY, JSON.stringify({ kind: "blob", settings: {} }));
  const blob = createEffects(null, false, () => SEED);
  expect(blob.kind()).toBe("blob");
  expect(blob.addressed()).toBeNull();
});

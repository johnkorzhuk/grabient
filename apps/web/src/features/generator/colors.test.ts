import { canonical, decodePalette, encodePalette, type Palette } from "@grabient/engine";
import { lchToSrgb, toHex } from "@grabient/engine/color.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import { anchorsFromHexes } from "@grabient/engine/spec.ts";
import { expect, test } from "vitest";
import { stepsHolding, withColor, withOneMore, without } from "./colors.ts";
import { FIRST, STARTS } from "./starts.ts";

const of = (...hexes: string[]): Palette => canonical(anchorsFromHexes(hexes)!);
/* the palette's colors as its fields show them, once its seed has held them */
const hexes = (P: Palette | null) =>
  canonical(P!).anchors.map(a => toHex(lchToSrgb(a.l, a.c, a.own ?? a.h)));
const turns = (P: Palette) => P.anchors.slice(1).map((a, i) => a.h - P.anchors[i]!.h);

test("a color set is held as it was typed, and the others as they were", () => {
  const P = of("#1f3bff", "#ff8a3d", "#00c2a8");
  for (const hex of ["#ff0000", "#000000", "#ffffff", "#808080", "#0a0b0c", "#fefefe", "#123456"])
    for (const i of [0, 1, 2]) {
      const want = ["#1f3bff", "#ff8a3d", "#00c2a8"];
      want[i] = hex;
      expect(hexes(withColor(P, i, hex)), `${hex} at ${i}`).toEqual(want);
    }
  expect(withColor(P, 0, "no color")).toBeNull();
  expect(withColor(P, 3, "#ff0000")).toBeNull();
});

test("a color joins its neighbors the short way round the wheel, whatever stood there before", () => {
  /* the hue a color replaced was on would send red to blue the long way, through yellow and green */
  let P = of("#ff0000", "#00ff00");
  for (const hex of ["#00ffff", "#0000ff"]) P = canonical(withColor(P, 1, hex)!);
  expect(encodePalette(P)).toBe(encodePalette(of("#ff0000", "#0000ff")));
  /* in the middle, both its turns are short */
  const three = canonical(withColor(of("#ff0000", "#ffff00", "#0000ff"), 1, "#ff00ff")!);
  for (const turn of turns(three)) expect(Math.abs(turn)).toBeLessThanOrEqual(180.5);
});

test("what is past a color's neighbors keeps the way it goes", () => {
  /* a rainbow that goes once round, from red to red */
  const round = canonical({
    anchors: [0, 90, 180, 270, 360].map(h => ({ l: 0.7, c: 0.12, h }))
  });
  const next = canonical(withColor(round, 0, "#ff0000")!);
  /* each to the hue of the hex it shows */
  for (const [i, turn] of turns(next).slice(1).entries())
    expect(Math.abs(turn - turns(round)[i + 1]!)).toBeLessThan(2);
});

/* the same colors every run: any color, a gray or a near gray now and then, black and white */
function* random(seed: number): Generator<number, never> {
  for (let s = seed; ; ) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    yield s / 0x7fffffff;
  }
}
function picker(seed: number) {
  const next = random(seed);
  const roll = () => next.next().value;
  const byte = () => Math.floor(roll() * 256);
  const hex = () => {
    const [kind, g] = [roll(), byte()];
    const rgb =
      kind < 0.05
        ? [0, 0, 0]
        : kind < 0.1
          ? [255, 255, 255]
          : kind < 0.18
            ? [g, g, g]
            : kind < 0.24
              ? [g, Math.min(255, g + 2), g]
              : [byte(), byte(), byte()];
    return `#${rgb.map(v => v.toString(16).padStart(2, "0")).join("")}`;
  };
  return { roll, hex };
}

test("every color given is one of the gradient's own, however many there are", () => {
  const { hex } = picker(7);
  for (let K = 2; K <= 8; K++)
    for (let n = 0; n < 60; n++) {
      const list = Array.from({ length: K }, hex);
      for (const asked of [undefined, 3, 12, 100]) {
        const steps = stepsHolding(7, 2, K, asked);
        const stops = sampleStops(of(...list), steps).map(s => s.hex);
        const every = (steps - 1) / (K - 1);
        expect(
          list.map((_, i) => stops[i * every]),
          `${K} colors in ${steps} steps`
        ).toEqual(list);
      }
    }
});

test("a color nobody touched stands still, whatever is done to the others", () => {
  const { roll, hex } = picker(23);
  for (let n = 0; n < 250; n++) {
    /* from colors typed, and from a palette's own keyframes, which lie on a grid */
    let P = n % 2 ? of(hex(), hex()) : decodePalette(STARTS[n % STARTS.length]!.seed)!;
    for (let k = 0; k < 8; k++) {
      const [was, act, i] = [hexes(P), roll(), Math.floor(roll() * P.anchors.length)];
      const color = hex();
      const next = act < 0.35 ? withOneMore(P) : act < 0.5 ? without(P, i) : withColor(P, i, color);
      if (!next) continue;
      const now = hexes(next);
      if (act < 0.35) expect(now.slice(0, -1)).toEqual(was);
      else if (act < 0.5) expect(now).toEqual(was.filter((_, j) => j !== i));
      else expect(now).toEqual(was.map((h, j) => (j === i ? color : h)));
      P = canonical(next);
    }
  }
});

test("the steps follow the colors until a reader sets them, and come back with them", () => {
  const own: Record<number, number> = { 2: 7, 3: 7, 4: 7, 5: 9, 6: 11, 7: 13, 8: 15 };
  let steps = 7;
  let before = 2;
  for (const K of [3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2]) {
    steps = stepsHolding(steps, before, K);
    expect(steps, `${before} colors, then ${K}`).toBe(own[K]);
    before = K;
  }
  /* a reader's own count stays theirs, to the nearest that holds the colors */
  expect(stepsHolding(20, 2, 3)).toBe(21);
  expect(stepsHolding(21, 3, 4)).toBe(22);
  /* and stays one an address can say */
  for (let K = 2; K <= 8; K++)
    for (const asked of [-4, 0, 3, 100, 4000]) {
      const held = stepsHolding(7, K, K, asked);
      expect((held - 1) % (K - 1)).toBe(0);
      expect(held).toBeGreaterThanOrEqual(Math.max(3, K));
      expect(held).toBeLessThanOrEqual(100);
    }
});

test("a color more is seen at once, and leaves the rest alone", () => {
  for (const start of [
    ["#1f3bff", "#ff8a3d"],
    ["#ff0000", "#0000ff"],
    ["#000000", "#ffffff"],
    ["#ffffff", "#000000"],
    ["#777777", "#777777"]
  ]) {
    const P = of(...start);
    const more = hexes(withOneMore(P));
    expect(more.slice(0, -1)).toEqual(start);
    const [a, b] = [more.at(-1)!, more.at(-2)!].map(hex => Number.parseInt(hex.slice(1), 16));
    const apart = [16, 8, 0].map(s => Math.abs(((a! >> s) & 255) - ((b! >> s) & 255)));
    expect(Math.max(...apart), `${start} then ${more.at(-1)}`).toBeGreaterThan(40);
  }
  let P: Palette | null = of("#1f3bff", "#ff8a3d");
  for (let k = 3; k <= 8; k++) {
    P = withOneMore(P!);
    expect(P?.anchors).toHaveLength(k);
  }
  expect(withOneMore(P!)).toBeNull();
});

test("a color taken out leaves the others exactly, and two at least", () => {
  const P = of("#1f3bff", "#ff8a3d", "#00c2a8");
  expect(hexes(without(P, 1))).toEqual(["#1f3bff", "#00c2a8"]);
  expect(without(P, 5)).toBeNull();
  expect(without(of("#1f3bff", "#ff8a3d"), 0)).toBeNull();
});

test("the page's first gradient shows what it says: its middle is vivid where RGB's is dull", () => {
  const spread = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);
  const read = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = FIRST.map(read);
  const inRgb = a!.map((v, i) => (v + b![i]!) / 2);
  const middle = read(sampleStops(of(...FIRST), 7)[3]!.hex);
  expect(spread(middle)).toBeGreaterThan(2 * spread(inRgb));
});

test("every gradient to start from is a palette in the steps its colors have, from a collection with its own address", () => {
  expect(new Set(STARTS.map(s => s.slug)).size).toBe(STARTS.length);
  for (const s of STARTS) {
    expect(s.slug).toMatch(/^[a-z-]+-gradients$/);
    const K = decodePalette(s.seed)!.anchors.length;
    expect(s.steps, s.slug).toBe(stepsHolding(7, 2, K));
  }
});

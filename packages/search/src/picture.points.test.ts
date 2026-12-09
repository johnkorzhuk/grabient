import { expect, test, vi } from "vitest";
import { colorAt, imageSamples } from "./picture.ts";

/* V8's Maglev can give two objects made after a hot loop one storage for their numbers: it leaves the loop's compiled
   code between the making of an object and the storing of its numbers, and every object it leaves with holds the same
   two numbers, the compiled code's own. Two colors' points then stand on one spot. It takes code the engine has seen
   make a point and has never seen store its numbers, which a width that throws when it is read brings about. This
   file holds that one test, so that nothing reads a picture before it. */

const rgb = (hex: string) => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
const art = ["#1d3557", "#e63946", "#f4efe6", "#a8dadc", "#f4a261"];
/* flat colors in bands, one above the other */
function bands(colors: string[], w: number, h: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const [r, g, b] = rgb(colors[Math.floor((y * colors.length) / h)]);
    for (let x = 0; x < w; x++) px.set([r, g, b, 255], (y * w + x) * 4);
  }
  return px;
}

test("every point stands on its own color after readings that stopped at a point's making", async () => {
  // a width that counts how often a reading takes it as a number, and stops the reading at one of them
  let reads = 0;
  let stopAt = 0;
  const width = {
    valueOf: () => {
      if (++reads === stopAt) throw new Error("stopped");
      return 8;
    }
  } as unknown as number;
  const small = bands(art.slice(0, 1), 8, 12);
  /* the last three times a reading takes the width work out its one point. A second copy of the module counts them,
     so that this copy stores no point's numbers before the picture below. The count cannot be written here in its
     place: that reading is also the first to store a point's numbers, and without it the fault never shows */
  vi.resetModules();
  (await import("./picture.ts")).imageSamples(small, width, 12);
  const last = reads;
  for (let k = 0; k < 2; k++) {
    reads = 0;
    stopAt = last - 2;
    expect(() => imageSamples(small, width, 12)).toThrow("stopped");
  }
  const px = bands(art, 120, 80);
  const samples = imageSamples(px, 120, 80);
  expect(samples.map(s => s.hex).sort()).toEqual([...art].sort());
  for (const s of samples)
    expect(colorAt({ data: px, width: 120, height: 80 }, s.x, s.y)).toBe(s.hex);
});

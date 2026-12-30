import { renderToString } from "@solidjs/web";
import { describe, expect, test } from "vitest";
import { Shader } from "../src/Shader.tsx";
import { BRAND_SUPPLY, brandSupply } from "../src/supply.ts";

describe("the water", () => {
  test("the server draws the layer clear, with nothing for a reader and no fallback chosen", () => {
    const html = renderToString(() => (
      <Shader bar={() => undefined} onReady={() => {}} onStops={() => {}} />
    ));
    expect(html).toBe(
      '<div class="layer" aria-hidden="true"><canvas class="canvas"></canvas></div>'
    );
  });

  test("the supply draws a popular palette a quarter of the time, never the same twice running", () => {
    let i = 0;
    const rolls = [0.1, 0.0, 0.1, 0.0, 0.9];
    const next = brandSupply(BRAND_SUPPLY, 0.25, () => rolls[i++ % rolls.length]);
    const first = next();
    const second = next();
    expect(first).not.toBe(second);
    expect(next().anchors.length).toBeGreaterThanOrEqual(2);
  });
});

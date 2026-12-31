import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "@solidjs/web";
import { describe, expect, test } from "vitest";
import { eased, momentOf } from "./AdScene.tsx";
import { glide, irisPixel, irisToward } from "./ad-eye.ts";
import { adHref, ListAd } from "./ListAd.tsx";
import { PARTS } from "./pixeleye/boxes.ts";

/** The words of the markup, as a reader reads them. */
const text = (markup: string) =>
  markup
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the ad in a palette list's first cell", () => {
  test("leads to Pixeleye in a new tab, naming Grabient as the visit's source and its place as the content", () => {
    const html = renderToString(() => <ListAd place="palettes" />);
    const link = html.match(/<a [^>]*>/)![0];
    expect(link).toContain(`href="${adHref("palettes").replaceAll("&", "&amp;")}"`);
    expect(link).toContain('target="_blank"');
    // the referrer the site sends stays, where other links to other sites drop it, so Pixeleye sees grabient.com
    expect(link).toContain('rel="sponsored noopener"');
    const address = new URL(adHref("collection-search"));
    expect(address.origin + address.pathname).toBe("https://pixeleye.app/");
    expect(Object.fromEntries(address.searchParams)).toEqual({
      utm_source: "grabient",
      utm_content: "collection-search"
    });
  });

  test("says what the drawing says, in its language, then where it leads and that it is an ad", () => {
    const html = renderToString(() => <ListAd place="palettes" />);
    expect(html).toMatch(/<span[^>]*lang="en"[^>]*>\s*Pixel Eye: How good is your eye, really\?/);
    expect(text(html)).toMatch(/Play now\. pixeleye\.app Ad \(opens in a new tab\)$/);
    // the picture is the drawing those words say: nothing more for a screen reader (a bare alt is an empty one)
    const pictures = [...html.matchAll(/<img [^>]*>/g)].map(img => img[0]);
    expect(pictures).toHaveLength(1);
    for (const picture of pictures) expect(picture).toMatch(/ alt(="")?[ >]/);
  });

  test("lays the drawing in at once in a list and as it comes near in the editor, held still until the page is at rest", () => {
    const list = renderToString(() => <ListAd place="palettes" />);
    const similar = renderToString(() => <ListAd place="editor" />);
    expect(list).not.toContain('loading="lazy"');
    expect(similar.match(/loading="lazy"/g)).toHaveLength(1);
    // the scene that moves is none of the page's markup
    expect(list).not.toContain("<svg");
  });
});

describe("the ad's eye", () => {
  const near = (got: readonly number[], want: readonly number[]) => {
    for (const [i, value] of want.entries()) expect(got[i]).toBeCloseTo(value, 6);
  };

  test("looks straight ahead at a point on its middle", () => {
    expect(irisToward(0, 0, 100)).toEqual([0, 0]);
  });

  test("looks all the way toward a point past its reach, four pixels across and one up or down at most", () => {
    near(irisToward(500, 0, 100), [4, 0]);
    near(irisToward(-500, 0, 100), [-4, 0]);
    near(irisToward(0, 500, 100), [0, 1]);
    near(irisToward(0, -500, 100), [0, -1]);
    near(irisToward(400, 400, 100), [2 * Math.SQRT2, 1]);
  });

  test("looks part of the way toward a point within its reach, alike either way until the lids stop it", () => {
    near(irisToward(50, 0, 100), [2, 0]);
    near(irisToward(10, 0, 100), [0.4, 0]);
    near(irisToward(0, 20, 100), [0, 0.8]);
    near(irisToward(-30, 40, 100), [-1.2, 1]);
  });

  test("shows the pixel it shows until the iris is a fifth of a pixel past halfway to another", () => {
    expect(irisPixel(0, 0.69)).toBe(0);
    expect(irisPixel(0, 0.71)).toBe(1);
    expect(irisPixel(1, 0.31)).toBe(1);
    expect(irisPixel(1, 0.29)).toBe(0);
    expect(irisPixel(-1, -0.4)).toBe(-1);
    expect(Object.is(irisPixel(-1, -0.2), 0)).toBe(true);
    // a long way at once goes straight to the nearest
    expect(irisPixel(0, 2.6)).toBe(3);
  });

  test("glides to where it looks without passing it, alike at any frame rate", () => {
    let at = 0;
    let speed = 0;
    let most = 0;
    for (let frame = 0; frame < 60; frame++) {
      [at, speed] = glide(at, speed, 4, 1 / 60);
      most = Math.max(most, at);
    }
    expect(most).toBeLessThanOrEqual(4);
    expect(at).toBeCloseTo(4, 2);
    // most of the way in a fifth of a second
    let fifth = 0;
    let fifthSpeed = 0;
    for (let frame = 0; frame < 12; frame++)
      [fifth, fifthSpeed] = glide(fifth, fifthSpeed, 4, 1 / 60);
    expect(fifth).toBeGreaterThan(3.2);
    // two frames of a 120 Hz display land where one of a 60 Hz display does
    const [half, halfSpeed] = glide(0, 0, 4, 1 / 120);
    expect(glide(half, halfSpeed, 4, 1 / 120)[0]).toBeCloseTo(glide(0, 0, 4, 1 / 60)[0], 1);
  });
});

describe("the ad's scene", () => {
  const css = (): Keyframe => ({});

  test("stands at a moment's values at the moment, and eases to the next", () => {
    const motion = {
      loop: 10,
      ease: [0.42, 0, 0.58, 1],
      moments: [
        [0, 2],
        [0.5, 10],
        [1, 2]
      ],
      css
    } as const;
    expect(momentOf(motion, 0)).toEqual([2]);
    expect(momentOf(motion, 0.25)[0]).toBeCloseTo(6, 4);
    expect(momentOf(motion, 0.5)).toEqual([10]);
    expect(momentOf(motion, 0.1)[0]).toBeLessThan(2 + 8 * 0.2);
    expect(eased([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 4);
  });

  test("holds a moment until the next, or takes it in steps", () => {
    const moments = [
      [0, 1],
      [0.5, 0],
      [1, 1]
    ] as const;
    expect(momentOf({ loop: 1, ease: 0, moments, css }, 0.49)).toEqual([1]);
    expect(momentOf({ loop: 1, ease: 0, moments, css }, 0.5)).toEqual([0]);
    expect(momentOf({ loop: 1, ease: 2, moments, css }, 0.3)).toEqual([0.5]);
  });

  test("cuts each small layer's picture by the box the page lays it in", () => {
    const dir = join(import.meta.dirname, "pixeleye");
    for (const [part, { box }] of Object.entries(PARTS)) {
      const files = readdirSync(dir).filter(file =>
        new RegExp(`^${part}(-\\w+)?\\.svg$`).test(file)
      );
      expect(files.length, part).toBeGreaterThan(0);
      for (const file of files)
        expect(readFileSync(join(dir, file), "utf8"), file).toContain(`viewBox="${box.join(" ")}"`);
    }
  });
});

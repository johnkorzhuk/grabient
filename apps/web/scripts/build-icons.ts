/* The pictures the site serves as files, drawn by the code the Worker and the tabs draw with, so no file drifts from
   what the site draws:
   - public/grabient.png, the site's card: the default palette's share card, which stands in for any card that cannot
     be drawn and is every page's card that names none of its own;
   - public/email/head-sheet.png and head-letter.png, the heads of the emails that wear no palette;
   - favicon.svg and favicon-dark.svg, the mark in the brand's gradient (also the design document's);
   - the icons a browser takes as raster files, drawn from the mark by Chromium. Wherever an icon may be transparent it
     is the bar alone in the light scheme's colors. The two files Google Search reads carry the bar half way up their
     square (MARK_HALF), because a result shows a site's icon in a circle on a ground of Google's own, white in its
     dark theme, where the tab's bar is a sliver under an empty disc: favicon.ico and its PNGs (the sizes up to 48,
     also Safari's tab and the tab of a file that names no icon) and apple-touch-icon.png (the larger sizes, also the
     favicon services' copies, which Claude's directory draws, and a home screen, whose transparent pixels iOS fills
     with black itself). Every other one keeps the tab's bar: the manifest's icons, which an installed app shows on
     Windows and Linux and the MCP server names. Where a platform cuts its own shape from the square, the bar stands
     on the dark ground: the maskable icon (Android, macOS, ChromeOS). favicon-tile.ico is the bar on a rounded tile
     of the dark ground (the design document shows it);
   - public/about-1.png on, About's cards, one a day: a palette Random draws, in a view drawn at random, beside the
     Color space pane's scene of it (about-card.ts), by Chromium, from fixed seeds, and each logged;
   - public/gradient-generator.png, settings.png, bindings.png, mcp-server.png and contact.png, the cards of the
     generator and of the pages beside About in the side menu: a palette beside what the page does (page-cards.ts), by
     Chromium.
   Run it by hand when what a card draws changes (with a new CARD_VERSION), or the brand's gradient, the mark (with a
   new v on the manifest and its icons, which browsers keep a week), or what the color space or its pane draws:
   node apps/web/scripts/build-icons.ts */
import { writeFile } from "node:fs/promises";
import { decodePalette, encodePalette } from "@grabient/engine/codec.ts";
import { drawnView } from "@grabient/engine/view.ts";
import { MARK_FIXED, MARK_HALF, markSvg, markTileSvg } from "@grabient/ui/mark.ts";
import { color } from "@grabient/ui/tokens.ts";
import { chromium } from "@playwright/test";
import { ABOUT_CARDS, DEFAULT_SEED } from "../src/lib/page-meta.ts";
import { emailHead } from "../src/server/images/cards.ts";
import { drawCard, keyframeColors, lookOf } from "../src/server/images/paint.ts";
import { ABOUT_CARD, ABOUT_SEEDS, aboutCardHtml, aboutDraw, seeded } from "./about-card.ts";
import { PAGE_CARDS, type PageCard, pageCardHtml } from "./page-cards.ts";

const web = new URL("../public/", import.meta.url);
const design = new URL("../../design/public/", import.meta.url);
const write = (data: string | Uint8Array, name: string, ...roots: URL[]) =>
  Promise.all(roots.map(root => writeFile(new URL(name, root), data)));

const site = decodePalette(DEFAULT_SEED);
if (!site) throw new Error(`${DEFAULT_SEED} is no palette`);
await write(
  await drawCard(lookOf(site, drawnView(site)), keyframeColors(site), 1200, 630),
  "grabient.png",
  web
);
await write(await emailHead(undefined, 800, 200), "email/head-sheet.png", web);
await write(await emailHead(undefined, 1200, 300), "email/head-letter.png", web);
const mark = `${markSvg(MARK_FIXED)}\n`;
await write(mark, "favicon.svg", web, design);
await write(mark, "favicon-dark.svg", web);

/* An .ico may hold PNGs as they are: a six-byte header, a sixteen-byte entry per picture, then the pictures. */
function ico(frames: readonly { size: number; png: Uint8Array }[]): Uint8Array {
  const head = new DataView(new ArrayBuffer(6 + 16 * frames.length));
  head.setUint16(2, 1, true);
  head.setUint16(4, frames.length, true);
  let at = head.byteLength;
  frames.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head.setUint8(entry, size);
    head.setUint8(entry + 1, size);
    head.setUint16(entry + 4, 1, true);
    head.setUint16(entry + 6, 32, true);
    head.setUint32(entry + 8, png.length, true);
    head.setUint32(entry + 12, at, true);
    at += png.length;
  });
  const file = new Uint8Array(at);
  file.set(new Uint8Array(head.buffer));
  let offset = head.byteLength;
  for (const { png } of frames) {
    file.set(png, offset);
    offset += png.length;
  }
  return file;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const draw = async (svg: string, size: number) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}img{display:block;width:${size}px;height:${size}px}</style><img src="data:image/svg+xml,${encodeURIComponent(svg)}">`
    );
    await page.waitForFunction(() => document.images[0]?.complete);
    return page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: size, height: size }
    });
  };
  const alone = markSvg(MARK_FIXED, "light");
  const half = markSvg(MARK_FIXED, "light", MARK_HALF);
  const square = markTileSvg(color.dark.bg, MARK_FIXED, "square");
  for (const [name, svg, size] of [
    ["icon-192.png", alone, 192],
    ["icon-512.png", alone, 512],
    ["android-chrome-192x192.png", alone, 192],
    ["android-chrome-512x512.png", alone, 512],
    ["icon-maskable-512.png", square, 512],
    ["apple-touch-icon.png", half, 180]
  ] as const) {
    await write(await draw(svg, size), name, web);
  }
  const frames = async (svg: string) => {
    const drawn = [];
    for (const size of [16, 32, 48]) drawn.push({ size, png: await draw(svg, size) });
    return drawn;
  };
  const tab = await frames(half);
  await write(ico(tab), "favicon.ico", web);
  await write(tab[0].png, "favicon-16x16.png", web);
  await write(tab[1].png, "favicon-32x32.png", web);
  const tile = await frames(markTileSvg(color.dark.bg, MARK_FIXED, "tile"));
  await write(ico(tile), "favicon-tile.ico", web);
  const about = await browser.newPage({
    viewport: { width: ABOUT_CARD.w, height: ABOUT_CARD.h },
    deviceScaleFactor: ABOUT_CARD.scale
  });
  if (ABOUT_SEEDS.length !== ABOUT_CARDS)
    throw new Error(`${ABOUT_SEEDS.length} seeds for About's ${ABOUT_CARDS} cards`);
  for (const [i, seed] of ABOUT_SEEDS.entries()) {
    const drawn = aboutDraw(seeded(seed));
    await about.setContent(await aboutCardHtml(drawn));
    await write(await about.screenshot(), `about-${i + 1}.png`, web);
    console.log(
      `about-${i + 1}.png: /${encodePalette(drawn.palette)}?style=${drawn.style}&steps=${drawn.steps}&angle=${drawn.angle}`
    );
  }
  for (const page of Object.keys(PAGE_CARDS) as PageCard[]) {
    await about.setContent(await pageCardHtml(page));
    await about.evaluate(() => document.fonts.ready);
    await write(await about.screenshot(), PAGE_CARDS[page].file, web);
  }
} finally {
  await browser.close();
}
console.log(
  "icons: grabient.png, the email heads, the favicons, the home screen's icons, About's cards and the pages' cards"
);

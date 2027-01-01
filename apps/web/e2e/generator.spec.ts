import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { devices, expect, type Locator, type Page, test } from "@playwright/test";

/* The gradient generator at /gradient-generator: the document as a crawler reads it, a gradient worked as a list of
   colors, what takes it away, and how the page's entry keeps it. */

test.describe.configure({ timeout: 60_000 });
/* a press that finds nothing says so before the test's minute is out */
test.use({ actionTimeout: 8000 });

const HERE = "/gradient-generator";
const started = (page: Page) => page.waitForFunction(() => !("$_TSR" in window));
const color = (page: Page, n: number) =>
  page.getByRole("textbox", { name: `Color ${n}`, exact: true });
/** The gradient's colors as its fields say them. */
const colors = (page: Page) =>
  page
    .getByRole("textbox", { name: /^Color \d$/ })
    .evaluateAll(fields => fields.map(field => (field as HTMLInputElement).value));
/** Types over a field as a reader does: once entered it is read only until a key that types takes it again. */
async function say(page: Page, field: Locator, words: string) {
  await field.click();
  await page.keyboard.type(words);
  await page.keyboard.press("Enter");
}
const css = (page: Page) => page.locator("pre code").first();
/** The colors the CSS lists, before its lines for a wider screen. */
const listed = async (page: Page): Promise<string[]> =>
  (await css(page).innerText()).split("@media")[0]!.match(/#[0-9a-f]{6}/g) ?? [];
async function open(page: Page) {
  await page.goto(HERE);
  await started(page);
  await expect(color(page, 1)).toHaveValue("#1f3bff");
}

/** A PNG of upright bands of these colors, 40 pixels each. */
function bands(...hexes: string[]): Buffer {
  const crc = (data: Buffer) => {
    let c = ~0;
    for (const byte of data) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const width = 40 * hexes.length;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(40, 4);
  head.set([8, 2], 8);
  const row = Buffer.concat([
    Buffer.from([0]),
    ...hexes.flatMap(hex => Array<Buffer>(40).fill(Buffer.from(hex.slice(1), "hex")))
  ]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array<Buffer>(40).fill(row)))),
    chunk("IEND", Buffer.alloc(0))
  ]);
}

test("the document is the whole page before any script: its words, its colors, its CSS and where it leads", async ({
  browser,
  request
}) => {
  const html = await (await request.get(HERE)).text();
  expect(html).toMatch(/<title[^>]*>CSS Gradient Generator &amp; Maker \| Grabient<\/title>/);
  expect(html).toMatch(/<h1[^>]*>CSS gradient generator<\/h1>/);
  expect(html).toMatch(/<link[^>]*rel="canonical"[^>]*href="[^"]*\/gradient-generator"/);
  expect(html).toContain('"@type":"WebApplication"');
  // for a reader with no JavaScript too
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(HERE);
  expect(await colors(page)).toEqual(["#1f3bff", "#ff8a3d"]);
  await expect(css(page)).toContainText("linear-gradient(90deg, #1f3bff 0.0%");
  await expect(page.getByRole("heading", { name: "How to make a gradient" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sunset gradients" })).toHaveAttribute(
    "href",
    "/sunset-gradients"
  );
  await context.close();
});

test("a color typed, added, taken out and put back is the gradient's at once @firefox", async ({
  page
}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await open(page);
  await say(page, color(page, 1), "#ff0000");
  await expect(page.getByRole("button", { name: "Copy #ff0000" })).toBeVisible();
  // a color is typed with its hash or without, and anything else is no color
  await say(page, color(page, 2), "0000ff");
  expect(await colors(page)).toEqual(["#ff0000", "#0000ff"]);
  await say(page, color(page, 2), "blue-ish");
  expect(await colors(page)).toEqual(["#ff0000", "#0000ff"]);
  // red to blue goes the short way, through purple: no green stands between them
  await page.getByRole("tab", { name: "rgb", exact: true }).click();
  const middle = (await css(page).innerText()).match(/rgb\((\d+),? (\d+),? (\d+)\)/g)!;
  for (const stop of middle) expect(Number(stop.match(/\d+/g)![1])).toBeLessThan(60);

  // one more is the reader's to say: the keyboard is on it
  await page.getByRole("button", { name: "Add a color" }).click();
  await expect(color(page, 3)).toBeFocused();
  await page.keyboard.type("#00ff88");
  await page.keyboard.press("Enter");
  expect(await colors(page)).toEqual(["#ff0000", "#0000ff", "#00ff88"]);
  // taken out by the keyboard, which stays among the colors
  await page.getByRole("button", { name: "Remove color 2" }).focus();
  await page.keyboard.press("Enter");
  await expect(color(page, 2)).toBeFocused();
  expect(await colors(page)).toEqual(["#ff0000", "#00ff88"]);
  await expect(page.getByRole("button", { name: "Remove color 1" })).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => colors(page)).toEqual(["#ff0000", "#0000ff", "#00ff88"]);
  // to the most a gradient holds, and no further
  for (let n = 4; n <= 8; n++) await page.getByRole("button", { name: "Add a color" }).click();
  await expect(color(page, 8)).toBeVisible();
  await expect(page.getByRole("button", { name: "Add a color" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the tiles and the fields draw it, and Copy CSS and Download PNG take what is drawn", async ({
  page,
  context
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await expect(page.getByRole("button", { name: "Linear", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await page.getByRole("button", { name: "Radial", exact: true }).click();
  await expect(css(page)).toContainText("radial-gradient(circle at 50% 50%, #1f3bff");
  // a radial gradient has no angle to turn
  await expect(page.getByRole("spinbutton", { name: "Angle" })).toHaveCount(0);
  await page.getByRole("button", { name: "Angular", exact: true }).click();
  await say(page, page.getByRole("spinbutton", { name: "Angle" }), "45");
  await expect(css(page)).toContainText("conic-gradient(from 45deg, #1f3bff");

  /* the CSS on the page is the CSS every copy takes: under the controls, and over the picture */
  const main = page.getByRole("main");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await main.getByRole("button", { name: "Copy CSS" }).last().click();
  await expect.poll(copied).toContain("background: conic-gradient(from 45deg, #1f3bff");
  /* its file and its address too */
  await main.getByRole("button", { name: "Copying. Switch to download" }).click();
  const [sheet] = await Promise.all([
    page.waitForEvent("download"),
    main.getByRole("button", { name: "Download CSS" }).click()
  ]);
  expect(readFileSync(await sheet.path(), "utf8")).toContain("conic-gradient(from 45deg, #1f3bff");
  await main.getByRole("button", { name: "Downloading. Switch to links" }).click();
  await main.getByRole("button", { name: "Copy CSS link" }).click();
  await expect.poll(copied).toMatch(/\.css\?.*colors=hex/);
  await main.getByRole("button", { name: "Copying links. Switch to copy" }).click();
  await page.getByRole("tab", { name: "oklch", exact: true }).click();
  await expect(css(page)).toContainText("conic-gradient(from 45deg in oklch");
  await main.getByRole("button", { name: "Copy CSS" }).first().click();
  await expect.poll(copied).toContain("background: conic-gradient(from 45deg in oklch");
  const taken = await copied();
  expect(
    await page.evaluate(
      value => CSS.supports("background", value),
      taken.split(": ")[1]!.split(";")[0]!
    )
  ).toBe(true);

  const [file] = await Promise.all([
    page.waitForEvent("download"),
    main.getByRole("button", { name: "Download PNG" }).click()
  ]);
  const chunks: Buffer[] = [];
  for await (const part of await file.createReadStream()) chunks.push(part as Buffer);
  const png = Buffer.concat(chunks);
  // a screen's size, as the page says
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1920, 1080]);
});

test("every color chosen is in the gradient, however many there are and whatever the steps", async ({
  page
}) => {
  await open(page);
  const given = [
    "#fedcba",
    "#12ab9f",
    "#010203",
    "#00c2a8",
    "#ffcc00",
    "#7a1fa2",
    "#ffffff",
    "#e63946"
  ];
  const missing = async () => {
    const all = await listed(page);
    return (await colors(page)).filter(hex => !all.includes(hex));
  };
  for (const [i, hex] of given.entries()) {
    if (i > 1) await page.getByRole("button", { name: "Add a color" }).click();
    await say(page, color(page, i + 1), hex);
    await expect.poll(async () => (await colors(page))[i]).toBe(hex);
    expect(await missing(), `${i + 1} colors`).toEqual([]);
  }
  expect(await colors(page)).toEqual(given);
  // a step more or fewer, by the field's arrows or the page's keys, is the next count that holds them all
  const steps = page.getByRole("spinbutton", { name: "Steps" });
  await expect(steps).toHaveValue("15");
  await steps.focus();
  for (const [key, count] of [
    ["ArrowUp", "22"],
    ["ArrowDown", "15"],
    ["ArrowDown", "8"],
    ["ArrowDown", "8"]
  ] as const) {
    await page.keyboard.press(key);
    await expect(steps).toHaveValue(count);
    expect(await missing(), `${count} steps`).toEqual([]);
  }
  await steps.blur();
  await page.keyboard.press("]");
  await expect(steps).toHaveValue("15");
  await page.keyboard.press("[");
  await expect(steps).toHaveValue("8");
  await say(page, steps, "20");
  await expect(steps).toHaveValue("22");
  expect(await missing()).toEqual([]);
  // and with one fewer they are all still there
  await page.getByRole("button", { name: "Remove color 4" }).click();
  await expect.poll(() => colors(page)).toEqual(given.toSpliced(3, 1));
  expect(await missing()).toEqual([]);
});

test("an undo in a color's field is the gradient's until something is typed there", async ({
  page
}) => {
  await open(page);
  const add = page.getByRole("button", { name: "Add a color" });
  await add.click();
  await expect(color(page, 3)).toBeFocused();
  await page.keyboard.type("#00ff00");
  await page.keyboard.press("Enter");
  await add.click();
  await expect(color(page, 4)).toBeFocused();
  // nothing typed: the color just added goes, and what was typed in another field stays
  await page.keyboard.press("ControlOrMeta+z");
  await expect(color(page, 4)).toHaveCount(0);
  expect(await colors(page)).toEqual(["#1f3bff", "#ff8a3d", "#00ff00"]);
  expect(await listed(page)).toContain("#00ff00");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(color(page, 4)).toBeVisible();
  // what is typed is taken back first, as in any field
  await color(page, 2).click();
  await page.keyboard.type("#12");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(color(page, 2)).toHaveValue("#ff8a3d");
  await expect(color(page, 4)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(color(page, 4)).toHaveCount(0);
  expect(await colors(page)).toEqual(["#1f3bff", "#ff8a3d", "#00ff00"]);
});

test("a color picked is seen as it moves, and is one step of the undo", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Color 2: color picker" }).click();
  const picker = page.getByRole("dialog", { name: "Color picker" });
  await expect(picker).toBeVisible();
  const field = (await picker.locator("canvas").first().boundingBox())!;
  const at = (x: number, y: number) =>
    page.mouse.move(field.x + field.width * x, field.y + field.height * y);
  await at(0.3, 0.3);
  await page.mouse.down();
  for (const x of [0.4, 0.5, 0.6]) {
    await at(x, x);
    const [, second] = await colors(page);
    await expect.poll(async () => (await listed(page)).at(-1)).toBe(second);
  }
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  expect((await colors(page))[1]).not.toBe("#ff8a3d");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => colors(page)).toEqual(["#1f3bff", "#ff8a3d"]);
  await expect(page.getByRole("button", { name: "Undo" })).toHaveAttribute("aria-disabled", "true");
});

test("a color is taken as a stylesheet writes it, too @firefox", async ({ page }) => {
  await open(page);
  for (const [said, hex] of [
    ["#FFF", "#ffffff"],
    ["0af", "#00aaff"],
    ["rgb(1, 2, 3)", "#010203"],
    ["red", "#ff0000"],
    ["hsl(120 100% 25%)", "#008000"],
    ["black", "#000000"]
  ] as const) {
    await say(page, color(page, 1), said);
    await expect(color(page, 1)).toHaveValue(hex);
  }
  // no color, or one that is not whole, leaves the one there was
  for (const said of ["#12345", "transparent", "inherit", "rgb(1 2 3 / 50%)", "reddish"]) {
    await say(page, color(page, 1), said);
    await expect(color(page, 1)).toHaveValue("#000000");
  }
});

test("a small laptop's first screen has the picture and its CSS, and no color more moves them", async ({
  page
}) => {
  for (const [width, height] of [
    [1280, 720],
    [1366, 650],
    [1440, 900]
  ] as const) {
    await page.setViewportSize({ width, height });
    await open(page);
    const picture = page.getByRole("img", { name: "The gradient" });
    await expect(picture).toBeInViewport({ ratio: 1 });
    await expect(css(page)).toBeInViewport({ ratio: 1 });
    const place = async () => [await picture.boundingBox(), (await css(page).boundingBox())!.y];
    const before = await place();
    for (let n = 3; n <= 5; n++) await page.getByRole("button", { name: "Add a color" }).click();
    await expect(color(page, 5)).toBeVisible();
    expect(await place()).toEqual(before);
    await page.goto("about:blank");
  }
});

test("the colors stand in the picture's order in a language read from right to left", async ({
  page
}) => {
  await page.goto(`/ar${HERE}`);
  await started(page);
  const fields = page.locator("main input[type=text]:not([role])");
  const [first, second] = [await fields.nth(0).boundingBox(), await fields.nth(1).boundingBox()];
  expect(await fields.nth(0).inputValue()).toBe("#1f3bff");
  expect(first!.x).toBeLessThan(second!.x);
  expect(first!.y).toBe(second!.y);
});

test("the gradient stays with the page's entry: through a reload, and the editor and Back; a new visit opens fresh", async ({
  page
}) => {
  await open(page);
  await say(page, color(page, 1), "#00c2a8");
  await page.getByRole("button", { name: "Radial", exact: true }).click();
  await expect(css(page)).toContainText("radial-gradient");
  // written at most a few times a second
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(history.state?.gradient ?? null)))
    .toContain("radialGradient");
  // the address stays the generator's own
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(HERE);
  await page.reload();
  await expect.poll(() => colors(page)).toEqual(["#00c2a8", "#ff8a3d"]);
  await expect(css(page)).toContainText("radial-gradient");

  const editor = page.getByRole("link", { name: "Open in the editor" });
  await expect(editor).toHaveAttribute("href", /^\/k[\w-]+\?style=radialGradient$/);
  await editor.click();
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Keyframe 1, #00c2a8" })).toBeVisible();
  await page.goBack();
  await expect.poll(() => colors(page)).toEqual(["#00c2a8", "#ff8a3d"]);
  // its undo came back with it
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => colors(page)).toEqual(["#1f3bff", "#ff8a3d"]);

  await page.goto("/about");
  await page.goto(HERE);
  await started(page);
  expect(await colors(page)).toEqual(["#1f3bff", "#ff8a3d"]);
});

test("a picture gives its colors, and a file that is none says so", async ({ page }) => {
  await open(page);
  const choose = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: "From an image" }).click()
    ]);
    await chooser.setFiles(file);
  };
  await choose({
    name: "bands.png",
    mimeType: "image/png",
    buffer: bands("#e63946", "#f1c40f", "#2a6fdb")
  });
  await expect
    .poll(async () => (await colors(page)).toSorted())
    .toEqual(["#2a6fdb", "#e63946", "#f1c40f"]);
  const read = await colors(page);
  await choose({ name: "one.png", mimeType: "image/png", buffer: bands("#2a6fdb") });
  await expect.poll(() => colors(page)).toEqual(["#2a6fdb", "#2a6fdb"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => colors(page)).toEqual(read);
  await choose({ name: "notes.txt", mimeType: "image/png", buffer: Buffer.from("no picture") });
  await expect(page.getByText("Couldn't read this image.")).toBeVisible();
  expect(await colors(page)).toEqual(read);
});

test("a gradient to start from lands in the tool, in view, as one step of the undo, how it is drawn and all", async ({
  page
}) => {
  await open(page);
  // the reader's own, which the start takes the place of
  await say(page, page.getByRole("spinbutton", { name: "Angle" }), "120");
  await expect(css(page)).toContainText("linear-gradient(120deg");
  const mine = await css(page).innerText();
  const start = page.getByRole("button", { name: "Start from Rainbow gradients" });
  await start.scrollIntoViewIfNeeded();
  await start.click();
  await expect(color(page, 8)).toBeVisible();
  await expect(css(page)).toContainText("conic-gradient");
  await expect(page.getByRole("img", { name: "The gradient" })).toBeInViewport({ ratio: 0.9 });
  const theirs = await css(page).innerText();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => css(page).innerText()).toBe(mine);
  expect(await colors(page)).toEqual(["#1f3bff", "#ff8a3d"]);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => css(page).innerText()).toBe(theirs);
  // a reload keeps the way back
  await expect.poll(() => page.evaluate(() => history.state.gradient.at)).toContain("angular");
  await page.reload();
  await started(page);
  await expect(css(page)).toContainText("conic-gradient");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => css(page).innerText()).toBe(mine);
});

test("on a phone the picture stays in view while the controls under it are worked, and gives a finger typing its room", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  await open(page);
  // nothing runs past the page
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    )
  ).toBe(0);
  const picture = page.getByRole("img", { name: "The gradient" });
  await page.getByRole("button", { name: "Random" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollBy(0, 200));
  await expect(picture).toBeInViewport({ ratio: 0.9 });
  const header = await page.getByRole("banner").boundingBox();
  await expect
    .poll(async () => Math.round((await picture.boundingBox())!.y - header!.height))
    .toBeLessThanOrEqual(1);
  // a finger's new color opens no keyboard
  await page.getByRole("button", { name: "Add a color" }).tap();
  await expect(color(page, 3)).toBeVisible();
  await expect(color(page, 3)).not.toBeFocused();
  // typing one takes the picture out of the way
  await color(page, 3).tap();
  await expect(color(page, 3)).toBeFocused();
  await expect
    .poll(() => picture.evaluate(el => getComputedStyle(el.closest("[class*=show]")!).position))
    .toBe("static");
  await context.close();
});

test("the home leads to it from a place its lists keep, so nothing under it stands lower than a list's", async ({
  page
}) => {
  await page.goto("/");
  await started(page);
  const link = page.getByRole("main").getByRole("link", { name: "Gradient generator" });
  await expect(link).toHaveAttribute("href", HERE);
  const top = async () => (await page.getByRole("heading", { level: 2 }).first().boundingBox())!.y;
  const home = await top();
  await page.goto("/palettes");
  await started(page);
  expect(await top()).toBe(home);
  // and from the foot of every page
  await expect(
    page.getByRole("contentinfo").getByRole("link", { name: "Gradient generator" })
  ).toHaveAttribute("href", HERE);
});

import { devices, expect, type Page, test } from "@playwright/test";

/* The gradient generator at /gradient-generator: the editor on a gradient to begin with, at an address of its own. What
   a crawler reads there, what a reader opens, and how the first change makes it a palette like any other. */

test.describe.configure({ timeout: 60_000 });
/* a press that finds nothing says so before the test's minute is out */
test.use({ actionTimeout: 8000 });

const HERE = "/gradient-generator";
const PALETTE = "/kAR87_3_ij0";
const NAME = "Gradient generator";
const COLORS = "Vivid blue, purple, pink and orange gradient";

const here = (page: Page) => {
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const entries = (page: Page) => page.evaluate(() => history.length);
/* the editor's own heading: the static page under it has one too, for whoever has no editor */
const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const editor = (page: Page) => page.getByRole("complementary", { name: "Editor" });
async function open(page: Page, path = HERE) {
  await page.goto(path);
  await expect(editor(page)).toBeVisible();
  await expect(page.locator(".palette-static")).toHaveCount(0);
}

test("the document is the generator's before any script: its title, its heading, its address and what it is for", async ({
  browser,
  request
}) => {
  const html = await (await request.get(HERE)).text();
  expect(html).toMatch(
    /<title[^>]*>Gradient Generator &amp; Maker: CSS, SVG, PNG \| Grabient<\/title>/
  );
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  expect(html).toMatch(/<h1[^>]*>Gradient generator<\/h1>/);
  expect(html).toMatch(/<link[^>]*rel="canonical"[^>]*href="[^"]*\/gradient-generator"/);
  expect(html).toContain('"@type":"WebApplication"');
  // for a reader with no JavaScript too: what it is for, the gradient as colors and as CSS, and where it leads
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(HERE);
  await expect(heading(page)).toHaveText(NAME);
  const words = page.locator(".palette-static");
  await expect(words).toContainText("Make a CSS gradient from 2 to 8 colors");
  await expect(words.locator("[data-stops] li")).toHaveText([
    "#1f3bff",
    /^#/,
    /^#/,
    /^#/,
    /^#/,
    /^#/,
    "#ff8a3d"
  ]);
  await expect(words.locator("pre")).toContainText("linear-gradient(90deg in oklch");
  await expect(words.getByRole("link", { name: "Collections" })).toBeVisible();
  await expect(words.getByRole("link", { name: "Gradient generator" })).toHaveCount(0);
  await context.close();
});

test("it opens the editor on a gradient to begin with, and the first change is a palette of its own @firefox", async ({
  page
}) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await open(page);
  await expect(heading(page)).toHaveText(NAME);
  await expect(page).toHaveTitle("Gradient Generator & Maker: CSS, SVG, PNG | Grabient");
  // the gradient itself, whatever this browser plays over other palettes
  await expect(page.getByRole("img", { name: "The gradient", exact: true })).toBeVisible();
  const before = await entries(page);
  await page.getByRole("option", { name: /^Keyframe 2,/ }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  await hex.click();
  await page.keyboard.type("teal");
  await page.keyboard.press("Enter");
  await expect.poll(() => here(page)).toMatch(/^\/k[\w-]{9,}$/);
  await expect(heading(page)).toHaveText("Rainbow from blue to teal gradient");
  await expect(page).toHaveTitle(/^Rainbow from blue to teal gradient/);
  // the same page through it: the keyboard is where it was, and Back leaves it in one press
  await expect(hex).toBeFocused();
  expect(await entries(page)).toBe(before);
  // an undo back to the gradient it opened on is at the palette's own address, under the palette's name
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe(PALETTE);
  await expect(heading(page)).toHaveText(COLORS);
  await expect(page).toHaveTitle(new RegExp(`^${COLORS}`));
  await page.goBack();
  await expect.poll(() => here(page)).toBe("/");
  expect(errors).toEqual([]);
});

test("how the gradient is drawn, a lock and the selection are the palette's to say, at its own address", async ({
  page
}) => {
  await open(page);
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Radial", exact: true }).click();
  await expect.poll(() => here(page)).toBe(`${PALETTE}?style=radialGradient`);
  await expect(heading(page)).toHaveText(/ radial gradient$/);

  await open(page);
  await page.getByRole("button", { name: "Lock lightness" }).click();
  await expect.poll(() => here(page)).toBe(`${PALETTE}?lock=lightness`);

  await open(page);
  await page.getByRole("button", { name: "Add to selection" }).first().click();
  await page
    .getByRole("button", { name: /^Selection 1/ })
    .first()
    .click();
  await expect.poll(() => here(page)).toBe(`${PALETTE}?selection`);
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
});

test("the home and a palette's foot lead to it in the app, and Back returns to the palette", async ({
  page
}) => {
  await page.goto("/");
  await page.waitForFunction(() => !("$_TSR" in window));
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  const link = page.getByRole("main").getByRole("link", { name: "Gradient generator" });
  await expect(link).toHaveAttribute("href", HERE);
  await link.click();
  await expect.poll(() => here(page)).toBe(HERE);
  await expect(editor(page)).toBeVisible();
  await expect(heading(page)).toHaveText(NAME);
  expect(await page.evaluate(() => "sameDocument" in window)).toBe(true);

  await open(page, "/kS7CQ31Do6asvY-");
  const named = await heading(page).innerText();
  await page.locator(`footer a[href="${HERE}"]`).click();
  await expect.poll(() => here(page)).toBe(HERE);
  await expect(heading(page)).toHaveText(NAME);
  await page.goBack();
  await expect.poll(() => here(page)).toBe("/kS7CQ31Do6asvY-");
  await expect(heading(page)).toHaveText(named);
});

test("the home's way to it takes a place its lists keep, so nothing under it stands lower than a list's", async ({
  page
}) => {
  const top = async (path: string) => {
    await page.goto(path);
    await page.waitForFunction(() => !("$_TSR" in window));
    return (await page.getByRole("heading", { level: 2 }).first().boundingBox())!.y;
  };
  expect(await top("/")).toBe(await top("/palettes"));
});

test("on a phone the picture's caption says what the page is, in the reader's language", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  for (const [path, name] of [
    [HERE, NAME],
    [`/ja${HERE}`, "グラデーションジェネレーター"]
  ] as const) {
    await page.goto(path);
    await expect(page.locator(".palette-static")).toHaveCount(0);
    const caption = page.getByRole("main").getByText(name, { exact: true }).first();
    await expect(caption).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )
    ).toBe(0);
  }
  await context.close();
});

test("its address is one page: no query makes another, and nothing of a palette's hangs from it", async ({
  request
}) => {
  const answer = async (path: string) => {
    const response = await request.get(path, { maxRedirects: 0 });
    const to = response.headers().location;
    return [response.status(), to ? new URL(to, "http://x").pathname : null];
  };
  expect(await answer(`${HERE}?style=radialGradient&steps=9`)).toEqual([301, HERE]);
  expect(await answer("/css-gradient-generator")).toEqual([301, HERE]);
  expect(await answer("/de/gradient-maker")).toEqual([301, `/de${HERE}`]);
  expect((await answer(`${HERE}/examples`))[0]).toBe(404);
  expect((await answer(`${HERE}.md`))[0]).toBe(404);
});

import {
  type BrowserContextOptions,
  devices,
  expect,
  type Locator,
  type Page,
  type Route,
  test
} from "@playwright/test";
import { live } from "./live.ts";

/* The editor at a palette's address: the static page the server sends, the editor the browser draws over it, the
   address that follows each edit in place, the undo the entry keeps, and what the page asks the server. */

/* The first tests meet a dev server that has transformed nothing yet, and they run beside each other: each has a
   minute. */
test.describe.configure({ timeout: 60_000 });

const SEED = "kS7CQ31Do6asvY-";

/* The palette's page as these tests meet it: a gradient. A page whose address names no style plays the reader's own
   choice of effect, the fluted glass until they pick another, over the address it came at; these tests are the
   gradient's, so the reader here chose the gradient. */
const chose = (at: Pick<Page, "addInitScript">, kind: string | null) =>
  at.addInitScript(kind => localStorage.setItem("grabient-effect", JSON.stringify({ kind })), kind);
test.beforeEach(({ page }) => chose(page, null));
const addressOf = (href: string) => {
  const url = new URL(href);
  return url.pathname + url.search;
};
const here = (page: Page) => addressOf(page.url());
const entries = (page: Page) => page.evaluate(() => history.length);

/** The most any channel of any pixel differs by between two screenshots of one size. */
const furthest = (page: Page, one: string, other: string) =>
  page.evaluate(
    async pngs => {
      const pixels = async (png: string) => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d");
        context?.drawImage(image, 0, 0);
        return context?.getImageData(0, 0, image.width, image.height).data ?? [];
      };
      const [a, b] = await Promise.all(pngs.map(pixels));
      let most = a.length === b.length ? 0 : 255;
      for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i]));
      return most;
    },
    [one, other]
  );

/** Opens a palette's page and waits for the editor to stand where the static page was. */
async function open(page: Page, address = `/${SEED}`) {
  await page.goto(address);
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
}

test("the server sends the static page, and the editor takes its place", async ({
  page,
  request
}) => {
  const html = await (await request.get(`/${SEED}`)).text();
  expect(html).toContain('class="palette-static"');
  expect(html).toMatch(/<h1 dir="auto">[^<]+<\/h1>/);
  await open(page);
  await expect(page.locator(".palette-static")).toHaveCount(0);
  await expect(page.getByRole("img", { name: "The gradient" })).toBeVisible();
});

test("a reader new to the site plays the glass over an address that names no style, which keeps the address, the title and the description the server gave it until they pick a style", async ({
  page,
  request
}) => {
  // nothing kept in this browser: the choice is the glass, as a search engine's renderer meets the page
  await page.addInitScript(() => localStorage.removeItem("grabient-effect"));
  const html = await (await request.get(`/${SEED}`)).text();
  await open(page);
  const sent = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, "text/html");
    return {
      title: doc.title,
      description: doc.querySelector('meta[name="description"]')?.getAttribute("content"),
      canonical: doc.querySelector('link[rel="canonical"]')?.getAttribute("href")
    };
  }, html);
  const head = () =>
    page.evaluate(() => ({
      title: document.title,
      description: document.querySelector('meta[name="description"]')?.getAttribute("content"),
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute("href")
    }));
  await expect(page.getByRole("button", { name: /^Appearance: Fluted glass/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.glass ?? null)).toBeNull();
  // past the turn the address is written in: the page stands where it came, named as the server named it
  await page.waitForTimeout(1000);
  expect(here(page)).toBe(`/${SEED}`);
  expect(await head()).toEqual(sent);
  expect(await page.evaluate(() => localStorage.getItem("grabient-effect"))).toBeNull();
  const before = await entries(page);

  // a pick is the reader's own, the style that already plays too: the address and the title say it from here on
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Fluted glass", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${SEED}\\?style=glass`));
  await expect(page).toHaveTitle(/ fluted glass gradient \| Grabient$/);
  expect(await entries(page)).toBe(before);
});

test("an image search finds the palette's PNG under the painted picture, which no reader sees and the browser never asks for", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith(`/${SEED}.`)) asked.push(pathname);
  });
  await open(page);
  const under = page.locator(
    `picture:has(source[type="image/svg+xml"][srcset="/${SEED}.svg"]) img[src="/${SEED}.png"]`
  );
  await expect(under).toHaveAttribute("alt", / color palette$/);
  await expect(under).toHaveAttribute("aria-hidden", "true");
  await expect
    .poll(() => under.evaluate((img: HTMLImageElement) => img.complete && img.currentSrc))
    .toMatch(new RegExp(`/${SEED}\\.svg$`));
  expect(asked.filter(path => path.endsWith(".png"))).toEqual([]);
  // the paint covers it: without it no pixel of the picture changes by more than the level the glass presses' blur rounds
  const box = await page.getByRole("img", { name: "The gradient" }).boundingBox();
  if (!box) throw new Error("no picture");
  const shot = async () =>
    (await page.screenshot({ clip: box, animations: "disabled" })).toString("base64");
  const over = await shot();
  await under.evaluate(img => img.closest("picture")?.remove());
  const bare = await shot();
  const step = await furthest(page, over, bare);
  expect(step).toBeLessThanOrEqual(1);
  await open(page);
  await expect(under).toHaveCount(1);
  // an edit draws another palette, which has no file under it
  await page.keyboard.press(".");
  await expect(under).toHaveCount(0);
});

for (const [screen, options] of [
  ["a phone's 2.625", devices["Pixel 7"]],
  ["a desktop's 1.25", { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25 }]
] as [string, BrowserContextOptions][])
  test(`nothing under an effect shows along the picture's top on a screen of ${screen} pixels to one`, async ({
    browser
  }) => {
    const { defaultBrowserType: _, ...rest } = { defaultBrowserType: "", ...options };
    const context = await browser.newContext({ ...rest, reducedMotion: "reduce" });
    const page = await context.newPage();
    await open(page, `/${SEED}?style=blob`);
    const box = await page.locator("[data-picture-stage]").boundingBox();
    if (!box) throw new Error("no picture");
    const top = { x: box.x + box.width / 2, y: box.y - 1, width: 40, height: 4 };
    const shot = async () => (await page.screenshot({ clip: top })).toString("base64");
    const whole = await shot();
    // the gradient, and the palette's file under it
    await page.addStyleTag({
      content:
        "[data-picture-stage] > * { background: none !important } main picture { display: none }"
    });
    expect(await furthest(page, whole, await shot())).toBeLessThanOrEqual(2);
    await context.close();
  });

test("a reader who touched the page before its sheet was near finds the palettes like it", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  await chose(context, null);
  const page = await context.newPage();
  await open(page);
  await page.getByRole("img", { name: "The gradient" }).tap();
  // moved by a script, which is no reader's touch: the tap before it is the one that counts
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole("region", { name: "Similar palettes" })).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.locator("main article").first()).toBeVisible();
  await context.close();
});

/* on the built site too, whose page lets go of the server's own as it is taken up, where a dev server's keeps it */
for (const [site, tag] of [
  ["", []],
  [" on the built site", ["@served"]]
] as const)
  test(`a phone's page leads on before its reader comes near the sheet, by the server's links, which go as the sheet has them${site}`, {
    tag: [...tag]
  }, async ({ browser }) => {
    const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
    const context = await browser.newContext(phone);
    const page = await context.newPage();
    await open(page);
    const links = () =>
      page
        .locator("main a[href]")
        .evaluateAll(all => new Set(all.map(a => a.getAttribute("href"))).size);
    await page.waitForTimeout(1000);
    const still = page.locator("main [data-links]");
    await expect(still.first()).toBeAttached();
    await expect(still.first()).toBeHidden();
    expect(await still.locator("a[href]").count()).toBeGreaterThan(3);
    await expect(page.locator(".palette-static")).toHaveCount(0);
    const before = await links();
    // the links alone: the page says what it is once
    await expect(page.locator("h1")).toHaveCount(1);
    await page.evaluate(() => scrollTo(0, 900));
    await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible();
    await expect(still).toHaveCount(0);
    // the sheet's own come with its rows, as its reader nears them
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(links).toBeGreaterThanOrEqual(before);
    await context.close();
  });

test("a phone whose connection goes before its reader has moved keeps its editor, and the sheet under it", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  const code = page.waitForRequest(
    /\/(assets\/Sheet-[^/]+\.js|src\/features\/editor\/Sheet\.tsx)(\?|$)/
  );
  await open(page);
  // the page asks for the sheet's code as it rests, though its reader is nowhere near it
  const sheet = (await code).url();
  await page.evaluate(url => import(url).then(() => {}), sheet);
  await context.setOffline(true);
  await page.evaluate(() => scrollTo(0, 900));
  await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible();
  await expect(page.locator(".palette-static")).toHaveCount(0);
  await context.close();
});

test("the sheet's code is asked for again where its first request dies with nobody saying the connection went", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  let died = 0;
  await page.route(/\/(assets\/Sheet-[^/]+\.js|src\/features\/editor\/Sheet\.tsx)(\?|$)/, route =>
    died++ ? route.continue() : route.abort()
  );
  await open(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  const edited = here(page);
  await page.evaluate(() => scrollTo(0, 900));
  await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible({ timeout: 20_000 });
  expect(died).toBeGreaterThan(1);
  expect(here(page)).toBe(edited);
  await expect(page.locator(".palette-static")).toHaveCount(0);
  await context.close();
});

for (const comes of [true, false])
  test(`a part whose script the browser holds as failed ${comes ? "comes with" : "takes nothing from"} the page loaded again at its address, once`, async ({
    browser
  }) => {
    const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
    const context = await browser.newContext(phone);
    const page = await context.newPage();
    let documents = 0;
    page.on("request", r => {
      if (r.isNavigationRequest()) documents++;
    });
    // as a browser that asks nobody again for a script that failed: the site answers, and the script never runs
    await page.route(
      /\/(assets\/Sheet-[^/]+\.js|src\/features\/editor\/Sheet\.tsx)(\?|$)/,
      route =>
        route.request().resourceType() === "script" && (documents === 1 || !comes)
          ? route.abort()
          : route.continue()
    );
    await open(page);
    await page.keyboard.press("i");
    await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
    const edited = here(page);
    await page.evaluate(() => scrollTo(0, 900));
    await expect.poll(() => documents, { timeout: 20_000 }).toBe(2);
    const editor = page.getByRole("complementary", { name: "Editor" });
    await expect(editor).toBeVisible();
    if (comes) await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible();
    // what is missing there too leaves its place empty, and the page as it is
    else await expect.poll(() => page.evaluate(() => history.state.again)).toBe(true);
    expect(here(page)).toBe(edited);
    await expect(page.locator(".palette-static")).toHaveCount(0);
    // the entry holds the edit
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => here(page)).toBe(`/${SEED}`);
    expect(documents).toBe(2);
    await context.close();
  });

test("no late part is asked for while the connection is known to be gone, and each comes as it returns", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  let gone = false;
  const asked: boolean[] = [];
  page.on("request", r => {
    if (/\/(assets\/Sheet-[^/]+\.js|src\/features\/editor\/Sheet\.tsx)(\?|$)/.test(r.url()))
      asked.push(gone);
  });
  await open(page);
  gone = true;
  await context.setOffline(true);
  // the page knows it: a link to a page that needs the server leads nowhere
  await expect(page.locator('main [aria-label^="Palettes like "]').first()).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await page.evaluate(() => scrollTo(0, 900));
  await expect(page.getByRole("spinbutton", { name: "Travel" })).toBeInViewport();
  gone = false;
  await context.setOffline(false);
  await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible();
  expect(asked).toEqual([false]);
  await context.close();
});

for (const { what, script, ask, come } of [
  {
    what: "the layer of an effect chosen",
    script: /\/FxLayer(-[^/]+\.js|\.tsx)(\?|$)/,
    async ask(page: Page) {
      await page.getByRole("button", { name: /^Appearance/ }).click();
      await page.getByRole("button", { name: "Silk", exact: true }).click();
    },
    come: (page: Page) => page.locator("main [data-fx-stage] ~ *, main [data-fx-stage]").first()
  },
  {
    what: "the menu's pictures",
    script: /\/(Glass|Blob|Fx)Art(-[^/]+\.js|\.tsx)(\?|$)/,
    ask: (page: Page) => page.getByRole("button", { name: /^Appearance/ }).click(),
    come: (page: Page) => page.locator("#appearance-menu [data-glass-still]").first()
  },
  {
    what: "the first frame of an effect reached for",
    script: /\/engine\/src\/blob\.ts(\?|$)/,
    async ask(page: Page) {
      const appearance = page.getByRole("button", { name: /^Appearance/ });
      const died = page.waitForEvent("requestfailed", r => /\/blob\.ts/.test(r.url()));
      await appearance.hover();
      await died;
      await appearance.click();
      await page.getByRole("button", { name: "Blob", exact: true }).click();
    },
    come: (page: Page) =>
      page.locator('main [data-blob-still][elementtiming="effect-still"][style*="background"]')
  },
  {
    what: "the account's collections",
    script: /\/Collect(-[^/]+\.js|\.tsx)(\?|$)/,
    ask: (page: Page) => page.getByRole("button", { name: "Add to selection" }).first().click(),
    come: (page: Page) => page.getByLabel("Add to collection").first()
  }
])
  test(`${what} whose script fails once leaves the editor standing, and comes a moment later`, async ({
    page
  }) => {
    const died = new Set<string>();
    await page.route(script, route => {
      const url = route.request().url();
      if (died.has(url)) return route.continue();
      died.add(url);
      return route.abort();
    });
    await open(page);
    const edited = page.getByRole("complementary", { name: "Editor" });
    await ask(page);
    await expect(come(page)).toBeVisible();
    expect(died.size).toBeGreaterThan(0);
    await expect(edited).toBeVisible();
  });

for (const width of [1440, 800])
  test(`a palette's page is printed whole from a window ${width} pixels wide: what waits its turn is drawn at once, and no sheet is empty`, async ({
    page
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const code = page.waitForRequest(
      /\/(assets\/Sheet-[^/]+\.js|src\/features\/editor\/Sheet\.tsx)(\?|$)/
    );
    await open(page);
    // here, whether its sheet is drawn yet or not
    await page.evaluate(url => import(url).then(() => {}), (await code).url());
    /* what the page holds as the printer lays it out */
    await page.evaluate(() =>
      addEventListener("afterprint", () =>
        Object.assign(window, {
          printed: {
            plots: document.querySelectorAll("aside[data-narrow] [data-axis] svg[aria-label]")
              .length,
            contrast: document.querySelectorAll('[role="grid"][aria-label="Text contrast"]').length,
            footer: document.querySelectorAll("main footer").length
          }
        })
      )
    );
    const sheets = async () =>
      (await page.pdf({ format: "A4", printBackground: true }))
        .toString("latin1")
        .match(/\/Type\s*\/Page\b/g)?.length;
    const count = await sheets();
    expect(await page.evaluate(() => (window as unknown as { printed: object }).printed)).toEqual({
      plots: 3,
      contrast: 1,
      footer: 1
    });
    // as many sheets as the same page takes from a window as wide as the paper, where nothing changes for it
    await page.setViewportSize({ width: 794, height: 900 });
    await page.locator("main footer").scrollIntoViewIfNeeded();
    await expect(page.locator("aside [data-axis] svg[aria-label]")).toHaveCount(3);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect(page.locator("[data-picture-stage]")).toBeVisible();
    expect(count).toBe(await sheets());
    await page.setViewportSize({ width, height: 900 });
    // and the window has its page back
    await expect(page.getByRole("complementary", { name: "Editor" })).toHaveCount(1);
  });

test("a heart pressed signed out just after an edit leads to sign in with the edit, and Back returns to it", async ({
  page
}) => {
  await open(page);
  const heart = page
    .getByRole("group", { name: "Palette actions" })
    .first()
    .getByRole("button", { name: /^Like/ });
  await expect(heart).toBeEnabled();
  await page.keyboard.press("i");
  await heart.click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  const back = new URL(page.url()).searchParams.get("redirect");
  expect(back).toMatch(/^\/k/);
  expect(back).not.toBe(`/${SEED}`);
  await page.goBack();
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  expect(here(page)).toBe(back);
});

test("the server's page says how its palette is drawn for a crawler, and the editor's page says it to no reader", async ({
  page,
  request
}) => {
  const html = await (await request.get(`/${SEED}`)).text();
  const own = /<p>(?:<!--[^>]*-->)*(Linear gradient, [^<]+)/.exec(html)?.[1] ?? "";
  expect(own).toMatch(
    /^Linear gradient, 7 colors at 90°: (#[0-9a-f]{6}, ){6}#[0-9a-f]{6}\. Edit and export CSS, SVG, PNG or a shader\.$/
  );
  await open(page);
  await expect(page.getByText(/Edit and export CSS, SVG, PNG or a shader\./)).toHaveCount(0);
  await page.keyboard.press(".");
  await expect(page.getByText(/Edit and export CSS, SVG, PNG or a shader\./)).toHaveCount(0);
});

test.describe("while the editor's code loads", () => {
  /** Holds every script the page asks for; the returned function lets them through, or fails them. */
  async function holdScripts(page: Page) {
    const held: Route[] = [];
    let holding = true;
    await page.route("**/*", route => {
      if (holding && route.request().resourceType() === "script") held.push(route);
      else void route.continue();
    });
    return async (how: "continue" | "abort") => {
      holding = false;
      await Promise.all(held.map(route => (how === "abort" ? route.abort() : route.continue())));
    };
  }
  /** Whether the static page was visible, frame by frame, from the first frame that held it. */
  const frames = (page: Page) => page.evaluate(() => (window as { shown?: boolean[] }).shown ?? []);
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const shown: boolean[] = [];
      Object.assign(window, { shown });
      const record = () => {
        const fallback = document.querySelector(".palette-static");
        if (fallback && shown.length < 2000) shown.push(fallback.checkVisibility());
        requestAnimationFrame(record);
      };
      requestAnimationFrame(record);
    });
  });

  test("no frame shows the static page, and the editor takes its place", async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto(`/${SEED}?size=2560x1664`, { waitUntil: "commit" });
    await page.locator(".palette-static").waitFor({ state: "attached" });
    await page.waitForTimeout(500);
    await expect(page.locator("html")).toHaveAttribute("data-seed-boot", "");
    await expect(page.locator(".palette-static")).toBeHidden();
    const before = await frames(page);
    expect(before.length).toBeGreaterThan(0);
    expect(before).not.toContain(true);
    await release("continue");
    await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot");
    await expect(page.locator(".palette-static")).toHaveCount(0);
    expect(await frames(page)).not.toContain(true);
  });

  /** The picture and the strip as a reader sees them: their boxes, the picture's paint, and each hex where it stands. */
  const drawn = (page: Page, root: string) =>
    page.evaluate(root => {
      const at = document.querySelector(root);
      const box = (el: Element | null | undefined) => {
        const r = el?.getBoundingClientRect();
        return r ? [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10) : null;
      };
      const stage = at?.querySelector('[class*="_stage_"]');
      const art = stage?.firstElementChild;
      const strip = at?.querySelector('[aria-label="Palette colors"], [class*="_still_"]');
      const labels = [...(strip?.querySelectorAll('[class*="_label_"]') ?? [])]
        .filter(label => label.checkVisibility())
        .map(label => {
          const style = getComputedStyle(label);
          return [label.textContent, box(label), style.fontSize, style.writingMode].join(" ");
        });
      return {
        stage: box(stage),
        art: art ? [box(art), getComputedStyle(art).backgroundImage] : null,
        strip: box(strip),
        labels
      };
    }, root);
  for (const { name, address, size, away } of [
    {
      name: "beside its side",
      address: `/${SEED}`,
      size: { width: 1600, height: 1000 },
      away: false
    },
    {
      name: "at a fixed size with the side away",
      address: `/${SEED}?size=1920x1080`,
      size: { width: 1600, height: 1000 },
      away: true
    },
    {
      name: "in two rows of upright hexes",
      address: `/${SEED}?steps=21`,
      size: { width: 1024, height: 768 },
      away: false
    },
    { name: "on a phone", address: `/${SEED}`, size: { width: 390, height: 844 }, away: false },
    {
      name: "on a small phone",
      address: `/${SEED}`,
      size: { width: 360, height: 740 },
      away: false
    }
  ])
    test(`the picture and the strip stand drawn before the editor's code comes, as the editor draws them: ${name}`, async ({
      page
    }) => {
      await page.setViewportSize(size);
      if (away) await page.addInitScript(() => localStorage.setItem("grabient-panel", "0"));
      const release = await holdScripts(page);
      await page.goto(address, { waitUntil: "commit" });
      const first = page.getByRole("img", { name: "The gradient" });
      await expect(first).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = await drawn(page, "main#main");
      if (!away) expect(before.labels.length).toBeGreaterThanOrEqual(7);
      const sent = await first.elementHandle();
      await release("continue");
      // the scripts held come at once, which a dev server that has transformed nothing yet takes its time over
      await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot", /.*/, {
        timeout: 30_000
      });
      const after = await drawn(page, "main#main");
      // the picture the server sent is the one that stands: the editor takes it up and draws no other
      expect(await sent?.evaluate(art => art.isConnected)).toBe(true);
      expect(before.labels.length).toBeGreaterThan(0);
      expect(before).toEqual(after);
      // nor does anything move once the strip has measured itself and says its hexes' size
      await expect(page.locator("main [data-sized]")).toBeAttached();
      expect(await drawn(page, "main#main")).toEqual(before);
    });

  test("a color pressed before the editor's code comes is copied at once, and a tap on the picture shows its presses", async ({
    browser
  }) => {
    const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
    const context = await browser.newContext({
      ...phone,
      permissions: ["clipboard-read", "clipboard-write"]
    });
    const page = await context.newPage();
    const release = await holdScripts(page);
    await page.goto(`/${SEED}`, { waitUntil: "commit" });
    const color = page.getByRole("button", { name: /^Copy #/ }).nth(1);
    const hex = ((await color.textContent()) ?? "").trim();
    await color.tap();
    await expect(color).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
    await expect(color).toHaveText(hex);
    const stage = page.locator("[data-picture-stage]");
    await page.getByRole("img", { name: "The gradient" }).tap();
    await expect(stage).toHaveAttribute("data-shown", "");
    const counted = page.waitForRequest(
      request => request.url().includes("/api/used") && !!request.postData()?.includes("hex")
    );
    await release("continue");
    await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot", /.*/, {
      timeout: 30_000
    });
    // the editor keeps the presses up, and counts the copy its page made
    await expect(stage).toHaveAttribute("data-shown", "");
    await page.goto("about:blank");
    await counted;
    await context.close();
  });

  test("a color copied before the editor's code comes takes its hex back, and never over one the editor gave it", async ({
    browser
  }) => {
    const context = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"]
    });
    const page = await context.newPage();
    await holdScripts(page);
    await page.goto(`/${SEED}`, { waitUntil: "commit" });
    const color = page.getByRole("button", { name: /^Copy #/ }).nth(1);
    await color.click();
    await expect(color).toHaveText("Copied");
    // an edit made as the page comes to life writes the color's new hex while the word stands
    await color.evaluate(el => {
      const word = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      if (word) word.nodeValue = "#123456";
    });
    await page.waitForTimeout(1300);
    await expect(color).toHaveText("#123456");
    await context.close();
  });

  test("the header's panel press made before the editor's code comes is answered as it comes", async ({
    page
  }) => {
    const held: Route[] = [];
    let holding = true;
    await page.route(
      /\/(assets\/Editor-[^/]+\.js|src\/features\/editor\/Editor\.tsx)(\?|$)/,
      route => {
        if (holding) held.push(route);
        else void route.continue();
      }
    );
    await page.goto(`/${SEED}`, { waitUntil: "commit" });
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Hide panel" }).click();
    holding = false;
    await Promise.all(held.map(route => route.continue()));
    await expect(page.getByRole("button", { name: "Show panel" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("complementary", { name: "Editor" })).toHaveCount(0);
  });

  /* what a page plays, as its first screen is sent: the layer over the gradient, and the still its holder names */
  const PLAYS = [
    { name: "the glass", query: "?style=glass&angle=45", still: "[data-glass-still]" },
    { name: "the blob", query: "?style=blob&shape=3", still: "[data-blob-still]" },
    { name: "the silk", query: "?style=silk&angle=45&shape=7", still: "[data-fx-still]" },
    {
      name: "the aurora, which lets the page through",
      query: "?style=aurora",
      still: "[data-fx-still]"
    },
    {
      name: "the papercut at a fixed size, soft and grained",
      query: "?style=papercut&soft=20&grain=30&size=1200x630",
      still: "[data-fx-still]"
    },
    {
      name: "a reader's own glass over an address that names no style, whose name takes a line more",
      query: "",
      still: "[data-glass-still]"
    }
  ];
  for (const { name, query, still } of PLAYS)
    test(`the picture of ${name} is the server's before and after the editor's code comes, its still painted by the one name`, async ({
      page
    }) => {
      await page.addInitScript(() => localStorage.removeItem("grabient-effect"));
      const problems: string[] = [];
      page.on("pageerror", error => problems.push(error.message));
      const release = await holdScripts(page);
      await page.goto(`/${SEED}${query}`, { waitUntil: "commit" });
      const holder = page.locator(`[data-picture-stage] ${still}`);
      await expect(holder).toBeVisible();
      /* painted by the style in the head that names it, and marked for the players, which wait for its paint */
      await expect(holder).toHaveAttribute("elementtiming", "effect-still");
      const looks = () =>
        holder.evaluate(el => {
          const layer = el.parentElement as HTMLElement;
          const picture = layer.parentElement as HTMLElement;
          const r = picture.getBoundingClientRect();
          return {
            named: Object.entries((el as HTMLElement).dataset).sort(),
            /* the aurora's vector still gives way to the server's picture of it once that has come (FxLayer.tsx) */
            paint: getComputedStyle(el)
              .backgroundImage.slice(0, 120)
              .replace(
                /^url\("(data:image\/svg|http[^"]*\/api\/fx-still).*/,
                "the still of a vector effect"
              ),
            blur: getComputedStyle(layer).filter,
            under: getComputedStyle(picture).backgroundImage.slice(0, 60),
            grain: picture.querySelectorAll(":scope > span").length,
            box: [r.x, r.y, r.width, r.height].map(Math.round),
            /* the name under it, whose lines the picture leaves room for */
            called: [...document.querySelectorAll<HTMLElement>("main section [id]")]
              .filter(name => name.checkVisibility())
              .map(name => name.innerText)[0]
          };
        });
      const before = await looks();
      expect(before.paint).not.toBe("none");
      const sent = await holder.elementHandle();
      const stage = await page.locator("[data-picture-stage]").elementHandle();
      await release("continue");
      await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot", /.*/, {
        timeout: 30_000
      });
      await expect(page.getByRole("button", { name: "Random" })).toBeVisible();
      expect(await sent?.evaluate(el => el.isConnected)).toBe(true);
      expect(await stage?.evaluate(el => el.isConnected)).toBe(true);
      await expect(holder).toHaveCount(1);
      expect(await looks()).toEqual(before);
      expect(problems).toEqual([]);
    });

  test("a soft, grained gradient is the server's before and after the editor's code comes, its blur drawn the same in every frame", async ({
    page
  }) => {
    const problems: string[] = [];
    page.on("pageerror", error => problems.push(error.message));
    await page.addInitScript(() => {
      const paints = new Set<string>();
      Object.assign(window, { paints });
      const look = () => {
        const picture = document.querySelector('[data-picture-stage] [role="img"]');
        if (picture) paints.add(getComputedStyle(picture).backgroundImage);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const release = await holdScripts(page);
    await page.goto(`/${SEED}?style=radialGradient&soft=40&grain=30`, { waitUntil: "commit" });
    const picture = page.getByRole("img", { name: "The gradient" });
    await expect(picture).toBeVisible();
    const looks = () =>
      picture.evaluate(el => ({
        paint: getComputedStyle(el).backgroundImage,
        grain: [...el.querySelectorAll(":scope > span")].map(
          layer => getComputedStyle(layer).backgroundImage.length
        )
      }));
    const before = await looks();
    expect(before.paint).toContain("radial-gradient(");
    expect(before.grain).toHaveLength(1);
    const sent = await picture.elementHandle();
    await release("continue");
    await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot", /.*/, {
      timeout: 30_000
    });
    await expect(page.getByRole("button", { name: "Random" })).toBeVisible();
    expect(await sent?.evaluate(el => el.isConnected)).toBe(true);
    expect(await looks()).toEqual(before);
    expect(
      await page.evaluate(() => [...(window as unknown as { paints: Set<string> }).paints])
    ).toEqual([before.paint]);
    expect(problems).toEqual([]);
  });

  for (const [kind, button, layer] of [
    ["silk", "Appearance: Silk, 1×", '[data-fx-still^="silk|"]'],
    [null, "Appearance: As saved", null]
  ] as const)
    test(`a reader whose own choice is ${kind ?? "the gradient"} never sees the glass the server drew for an address that names no style, nor its words`, async ({
      page
    }) => {
      await chose(page, kind);
      await page.addInitScript(() => {
        const seen: string[] = [];
        Object.assign(window, { seen });
        const look = () => {
          for (const el of document.querySelectorAll(
            '[data-picture-stage] [data-glass-still], header button[aria-label^="Appearance: Fluted"]'
          ))
            if (el.checkVisibility()) seen.push(el.localName);
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      const release = await holdScripts(page);
      await page.goto(`/${SEED}`, { waitUntil: "commit" });
      await expect(page.locator("[data-picture-stage]")).toBeVisible();
      // the page holds the glass, for the readers who play it, and this browser's mark hides it before the first paint
      await expect(page.locator("[data-picture-stage] [data-glass-still]")).toBeHidden();
      const words = () =>
        page
          .locator('header button[aria-controls="appearance-menu"]')
          .evaluateAll(all =>
            all.filter(el => el.checkVisibility()).map(el => el.getAttribute("aria-label"))
          );
      expect(await words()).toEqual(["Appearance: As saved"]);
      await release("continue");
      await expect(page.getByRole("button", { name: button })).toBeVisible({ timeout: 30_000 });
      if (layer) await expect(page.locator(`[data-picture-stage] ${layer}`)).toBeVisible();
      await expect(page.locator("[data-picture-stage] [data-glass-still]")).toHaveCount(0);
      expect(await words()).toEqual([button]);
      expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
      expect(here(page)).toBe(`/${SEED}`);
    });

  /* the header's button says the reader's own look over an address that names none, and is pressed as any other */
  for (const [who, kind, says] of [
    ["new to the site", undefined, "Appearance: Fluted glass, 1×"],
    ["whose own choice is the gradient", null, "Appearance: As saved"],
    ["whose own choice is the silk", "silk", "Appearance: As saved"]
  ] as const)
    for (const by of ["pointer", "keyboard"] as const)
      test(`a press on Appearance made by ${by} before any script has come opens its menu as the header comes alive, for a reader ${who}`, async ({
        page
      }) => {
        if (kind === undefined)
          await page.addInitScript(() => localStorage.removeItem("grabient-effect"));
        else await chose(page, kind);
        const release = await holdScripts(page);
        await page.goto(`/${SEED}`, { waitUntil: "commit" });
        const button = page.getByRole("button", { name: says, exact: true });
        await expect(button).toHaveCount(1);
        if (by === "pointer") await button.click();
        else {
          await button.focus();
          await page.keyboard.press("Enter");
        }
        await expect(page.locator("#appearance-menu")).toHaveCount(0);
        await release("continue");
        const menu = page.locator("#appearance-menu");
        await expect(menu).toBeVisible({ timeout: 30_000 });
        /* one button is left, which the menu hangs from and gives the keyboard back to */
        const buttons = page.locator('header button[aria-controls="appearance-menu"]');
        await expect(buttons).toHaveCount(1);
        await expect(buttons).toHaveAttribute("aria-expanded", "true");
        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
        await expect(buttons).toBeFocused();
      });

  test("the Appearance menu opened before the editor's code comes takes the effect pressed in it, which plays as the editor does", async ({
    page
  }) => {
    const held: Route[] = [];
    let holding = true;
    await page.route(
      /\/(assets\/Editor-[^/]+\.js|src\/features\/editor\/Editor\.tsx)(\?|$)/,
      route => {
        if (holding) held.push(route);
        else void route.continue();
      }
    );
    await page.goto(`/${SEED}`, { waitUntil: "commit" });
    await expect.poll(() => held.length).toBeGreaterThan(0);
    /* the header is live before the editor is: a press on it is answered at once. It has a button for each of two looks
       until it knows its reader's: the press lets go of the one that gives way under it, and takes the other */
    await expect
      .poll(
        async () => {
          const menu = page.locator("#appearance-menu");
          if (!(await menu.count()))
            await page
              .getByRole("button", { name: /^Appearance/ })
              .click({ timeout: 1000 })
              .catch(() => {});
          return menu.count();
        },
        { timeout: 30_000 }
      )
      .toBe(1);
    await page.getByRole("button", { name: "Silk", exact: true }).click();
    expect(here(page)).toBe(`/${SEED}`);
    holding = false;
    await Promise.all(held.map(route => route.continue()));
    await expect(page.getByRole("button", { name: "Appearance: Silk, 1×" })).toBeVisible({
      timeout: 30_000
    });
    await expect(page.locator('[data-picture-stage] [data-fx-still^="silk|"]')).toBeVisible();
    await expect.poll(() => here(page)).toBe(`/${SEED}?style=silk`);
  });

  /* The router writes these addresses its own way (a comma or a space escaped otherwise), so it loads the page again as
     it starts: its data and its location change while the page the server drew still waits for the editor */
  for (const [why, query] of [
    ["two locks", "?style=silk&lock=lightness,hue"],
    ["an aurora behind a range of its own", "?style=aurora&path=line,0:30,20:30,20:55,100:38"],
    ["a landing's tag with a space in it", "?style=silk&utm_campaign=Spring%20Sale"]
  ] as const)
    test(`a press made before the editor's code comes is answered on the page the server drew, its address written another way by the router: ${why}`, async ({
      page
    }) => {
      const held: Route[] = [];
      let holding = true;
      await page.route(
        /\/(assets\/Editor-[^/]+\.js|src\/features\/editor\/Editor\.tsx)(\?|$)/,
        route => {
          if (holding) held.push(route);
          else void route.continue();
        }
      );
      await page.goto(`/${SEED}${query}`, { waitUntil: "commit" });
      await expect.poll(() => held.length).toBeGreaterThan(0);
      const main = await page.locator("main").elementHandle();
      await live(page);
      await page.getByRole("button", { name: "Copying. Switch to download" }).first().click();
      holding = false;
      await Promise.all(held.map(route => route.continue()));
      await expect(
        page.getByRole("button", { name: "Downloading. Switch to links" }).first()
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot", /.*/);
      expect(await main?.evaluate(el => el.isConnected)).toBe(true);
      expect(here(page)).toBe(`/${SEED}${query}`);
    });

  test("an address that opens the selection over its palette shows the selection's screen first, never the page under it", async ({
    page
  }) => {
    await page.addInitScript(() => {
      const item = { seed: "kS7CQ31Do6asvY-", style: "linearGradient", steps: 7, angle: 90 };
      localStorage.setItem(
        "grabient-keyframe-exports",
        JSON.stringify({ version: 1, items: [item] })
      );
      const seen: string[] = [];
      Object.assign(window, { seen });
      const look = () => {
        const stage = document.querySelector("[data-picture-stage]");
        if (stage?.checkVisibility()) seen.push("the page's picture");
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(`/${SEED}?selection`);
    await expect(page.getByRole("heading", { name: "Selection" })).toBeAttached({
      timeout: 30_000
    });
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  });

  test("a script that fails to load brings the static page back, whole", async ({ page }) => {
    const release = await holdScripts(page);
    await page.goto(`/${SEED}?size=2560x1664`, { waitUntil: "commit" });
    await page.locator(".palette-static").waitFor({ state: "attached" });
    await expect(page.locator(".palette-static")).toBeHidden();
    await release("abort");
    await expect(page.locator(".palette-static")).toBeVisible();
    await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Download PNG" })).toHaveAttribute(
      "href",
      `/${SEED}.png?w=2560&h=1664`
    );
  });

  test("an editor whose own code fails to load leaves the static page, whole", async ({ page }) => {
    await page.route(
      /\/(assets\/Editor-[^/]+\.js|src\/features\/editor\/Editor\.tsx)(\?|$)/,
      route => route.abort()
    );
    await page.goto(`/${SEED}`);
    await expect(page.locator(".palette-static")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot");
    await expect(page.getByRole("complementary", { name: "Editor" })).toHaveCount(0);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("the static page is whole", async ({ page }) => {
      await page.goto(`/${SEED}?size=2560x1664`);
      await expect(page.locator("html")).not.toHaveAttribute("data-seed-boot");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const picture = await page.locator(".palette-static [data-picture]").boundingBox();
      if (!picture) throw new Error("no picture");
      expect(picture.width / picture.height).toBeCloseTo(2560 / 1664, 2);
      await expect(page.locator(".palette-static [data-stops] li")).toHaveCount(7);
      await expect(page.getByRole("link", { name: "Palette JSON" })).toHaveAttribute(
        "href",
        `/${SEED}.json`
      );
    });
    test("the static page's picture is the palette's own PNG, which an image search indexes, in its shape", async ({
      page
    }) => {
      await page.goto(`/${SEED}`);
      const picture = page.locator(".palette-static img[data-picture]");
      await expect(picture).toHaveAttribute("src", `/${SEED}.png`);
      await expect(picture).toHaveAttribute("alt", / color palette$/);
      await expect
        .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
      const box = await picture.boundingBox();
      if (!box) throw new Error("no picture");
      expect(box.width / box.height).toBeCloseTo(1200 / 630, 2);
    });
  });
});

test("the editor lays itself out without an error to report", async ({ page }) => {
  const reports: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/client-error")) reports.push(request.postData() ?? "");
  });
  await open(page);
  // past the first frames, where its observers measure the page, the strip and the sheet
  await page.waitForTimeout(1000);
  expect(reports).toEqual([]);
});

test("the strip of a palette of many colors goes to two rows and back as the window narrows and widens, without an error to report", async ({
  page
}) => {
  const reports: string[] = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/client-error")) reports.push(request.postData() ?? "");
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await open(page, `/${SEED}?steps=20`);
  // two rows stand taller than one: the strip's own size changes with what it reads of its width
  const strip = page.getByRole("group", { name: "Palette colors" });
  await expect(strip).not.toHaveAttribute("data-two");
  await page.setViewportSize({ width: 1400, height: 1000 });
  await expect(strip).toHaveAttribute("data-two", "");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect(strip).not.toHaveAttribute("data-two");
  await page.waitForTimeout(500);
  expect(reports).toEqual([]);
});

test("the strip and the plots come back from the selection's export screen at their own size, from its first frame", async ({
  page
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await open(page, `/${SEED}?steps=20`);
  const strip = page.getByRole("group", { name: "Palette colors" });
  await expect(strip).not.toHaveAttribute("data-two");
  await page
    .getByRole("group", { name: "Palette actions" })
    .first()
    .getByRole("button", { name: "Add to selection" })
    .click();
  await page
    .getByRole("button", { name: /^Selection/ })
    .first()
    .click();
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  // each frame as it is painted: an observer made after the page's own reports after theirs, just before the paint
  await page.evaluate(() => {
    const painted: string[] = [];
    Object.assign(window, { painted });
    const strip = document.querySelector('main [role="group"][aria-label="Palette colors"]');
    const plots = [...document.querySelectorAll('main svg[role="img"][width]')];
    const sizes = new ResizeObserver(() => {
      if (!strip?.getClientRects().length) return;
      const rows = strip.hasAttribute("data-two") ? "two rows" : "one row";
      const fit = plots.filter(
        plot =>
          Number(plot.getAttribute("width")) ===
          Math.round(plot.parentElement?.getBoundingClientRect().width ?? 0)
      );
      painted.push(`${rows}, ${fit.length} of ${plots.length} plots fit`);
    });
    if (strip) sizes.observe(strip);
  });
  await page.keyboard.press("Escape");
  await expect(strip).toBeVisible();
  await page.waitForTimeout(300);
  const painted = await page.evaluate(() => (window as unknown as { painted: string[] }).painted);
  expect(painted.length).toBeGreaterThan(0);
  expect(painted.filter(frame => frame !== "one row, 3 of 3 plots fit")).toEqual([]);
});

test("another spelling of an address answers with the canonical one", async ({ request }) => {
  const answer = await request.get(`/${SEED}?angle=90&steps=7&lock=hue,lightness`, {
    maxRedirects: 0
  });
  expect(answer.status()).toBe(301);
  const to = new URL(answer.headers().location ?? "", "http://localhost");
  expect(to.pathname + to.search).toBe(`/${SEED}?lock=lightness,hue`);
});

test("the document the edge keeps for an address is the same page for its lock words and campaign tags", async ({
  page,
  request
}) => {
  const plain = "/kQ4RjAYQ6_g?steps=6&angle=180";
  const kept = await (await request.get(plain)).text();
  const title = /<title[^>]*>([^<]*)<\/title>/.exec(kept)?.[1] ?? "";
  for (const words of ["&lock=hue", "&utm_source=news"]) {
    const address = plain + words;
    await page.route(
      url => url.pathname + url.search === address,
      route => route.fulfill({ body: kept, contentType: "text/html; charset=utf-8" })
    );
    await open(page, address);
    await page.waitForTimeout(1000);
    await expect(page).toHaveTitle(title);
    expect(here(page)).toBe(address);
  }
  await open(page, `${plain}&lock=hue`);
  await expect(
    page.getByRole("complementary", { name: "Editor" }).getByRole("button", { name: "Lock hue" })
  ).toHaveAttribute("aria-pressed", "true");
});

test("a palette is called by the title written for it however it is drawn, and its page's title says what it is drawn as after it, an effect too", async ({
  page,
  request
}) => {
  const facts = (await (await request.get("/api/palette-facts?seed=kQ4RjAYQ6_g")).json()) as {
    written?: { title: string; view: unknown };
  };
  expect(facts.written?.view).toEqual({ style: "linearGradient", steps: 6, angle: 180 });
  const title = facts.written?.title ?? "";
  expect(title).not.toBe("");
  // a title that ends by saying a form leaves the form to the view (engine/name.ts bareTitle)
  const bare = title.replace(/\s+(?:colou?r palette|gradient|palette|swatches)$/i, "");
  const written = `${bare} gradient | Grabient`;
  const heading = page.getByRole("heading", { level: 1 });
  await open(page, "/kQ4RjAYQ6_g?steps=6&angle=180");
  await expect(page).toHaveTitle(written);
  await expect(heading).toHaveText(title);
  // at other steps it is the same palette, and keeps its name
  await page.keyboard.press("]");
  await expect.poll(() => here(page)).toBe("/kQ4RjAYQ6_g?angle=180");
  await expect(page).toHaveTitle(written);
  await expect(heading).toHaveText(title);
  await page.keyboard.press("[");
  await expect.poll(() => here(page)).toBe("/kQ4RjAYQ6_g?steps=6&angle=180");
  await expect(page).toHaveTitle(written);
  // a turn of the angle keeps it
  await page.keyboard.press(".");
  await expect.poll(() => here(page)).toBe("/kQ4RjAYQ6_g?steps=6&angle=195");
  await page.waitForTimeout(500);
  await expect(page).toHaveTitle(written);
  // played as an effect it keeps its name, and the page's title says the effect in its style's place
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Rosette", exact: true }).click();
  await expect.poll(() => here(page)).toBe("/kQ4RjAYQ6_g?style=rosette&angle=195");
  await expect(page).toHaveTitle(`${bare} rosette | Grabient`);
  await expect(heading).toHaveText(title);
  await page.getByRole("button", { name: "Linear", exact: true }).click();
  await expect.poll(() => here(page)).toBe("/kQ4RjAYQ6_g?steps=6&angle=195");
  await expect(page).toHaveTitle(written);
});

test("in another language a palette's written title heads its page as it was written, over what its colors call it there", async ({
  page,
  request
}) => {
  const facts = (await (await request.get("/api/palette-facts?seed=kQ4RjAYQ6_g")).json()) as {
    written?: { title: string };
  };
  const title = facts.written?.title ?? "";
  expect(title).not.toBe("");
  await page.goto("/de/kQ4RjAYQ6_g?steps=6&angle=180");
  await expect(page.locator(".palette-static")).toHaveCount(0);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText(title);
  // under it, what its colors call it in German
  const colors = page.getByRole("paragraph").filter({ hasText: /, linearer Farbverlauf$/ });
  await expect(colors).toHaveCount(1);
  await expect(colors).toBeVisible();
  // drawn another way it keeps its title, and what its colors call it there stays under it
  await page.keyboard.press("]");
  await expect.poll(() => here(page)).toBe("/de/kQ4RjAYQ6_g?angle=180");
  await expect(heading).toHaveText(title);
  await expect(colors).toHaveCount(1);
});

test("random leads to a new palette at the view asked for", async ({ request }) => {
  const answer = await request.get("/random?style=radialGradient", { maxRedirects: 0 });
  expect(answer.status()).toBe(302);
  const to = new URL(answer.headers().location ?? "", "http://localhost");
  expect(to.pathname).toMatch(/^\/k[A-Za-z0-9_-]{8,49}$/);
  expect(to.searchParams.get("style")).toBe("radialGradient");
});

test("edits rewrite the address in place, and the undo walks them both ways", async ({ page }) => {
  await open(page);
  const before = await entries(page);
  await page.keyboard.press("b");
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  const first = here(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(first);
  const second = here(page);
  expect(await entries(page)).toBe(before);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe(first);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe(`/${SEED}`);
  // with nothing left to take back, an undo changes nothing and leaves nowhere
  await page.keyboard.press("ControlOrMeta+z");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => here(page)).toBe(first);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => here(page)).toBe(second);
  expect(await entries(page)).toBe(before);
});

test("a burst of presses writes the address at most once a rhythm, and the last press lands", async ({
  page
}) => {
  // Safari refuses a page more than a hundred history calls in thirty seconds
  await page.addInitScript(() => {
    const calls: number[] = [];
    Object.assign(window, { historyCalls: calls });
    for (const name of ["replaceState", "pushState"] as const) {
      const real = History.prototype[name];
      History.prototype[name] = function (this: History, ...args: [unknown, string, string?]) {
        calls.push(performance.now());
        return real.apply(this, args);
      };
    }
  });
  await open(page);
  const invert = await page.getByRole("button", { name: "Invert" }).boundingBox();
  if (!invert) throw new Error("no Invert press");
  const calls = () =>
    page.evaluate(() => [...(window as unknown as { historyCalls: number[] }).historyCalls]);
  const before = (await calls()).length;
  for (let i = 0; i < 15; i++) {
    await page.mouse.click(invert.x + invert.width / 2, invert.y + invert.height / 2);
    await page.waitForTimeout(40);
  }
  // an odd count of inverts is the palette inverted once
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
  const writes = (await calls()).slice(before);
  expect(writes.length).toBeGreaterThan(1);
  for (let i = 1; i < writes.length; i++)
    expect(writes[i]! - writes[i - 1]!).toBeGreaterThanOrEqual(300);
});

test("a press that leads to another entry lands the edit still waiting in the entry it leaves", async ({
  page
}) => {
  await open(page);
  const presses = page.getByRole("group", { name: "Palette actions" }).first();
  await presses.getByRole("button", { name: "Add to selection" }).click();
  const privacy = page.getByRole("link", { name: "Privacy", exact: true });
  for (const [leave, left] of [
    [() => presses.getByRole("button", { name: /^Selection/ }).click(), "selection"],
    [() => privacy.click(), "/privacy"]
  ] as const) {
    await page.keyboard.press("i");
    await expect.poll(() => here(page)).not.toContain("kS7CQ31Do6asvY-");
    const inverted = here(page);
    // the address was written a moment ago, so the next edit's waits its turn
    await page.keyboard.press("e");
    await leave();
    await expect.poll(() => here(page)).not.toBe(inverted);
    // the press's own entry is made a frame after the press: Back is from that entry
    await expect.poll(() => here(page)).toContain(left);
    await page.goBack();
    await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
    await expect.poll(() => here(page)).toBe("/kSqF5vKzob4kSRW");
    // back where the walk began, for the next press
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => here(page)).toBe(`/${SEED}`);
  }
});

test("U copies the address as the last edit leaves it", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  const inverted = here(page);
  // the address was written a moment ago, so the next edit's waits its turn
  await page.keyboard.press("e");
  await page.keyboard.press("u");
  await expect.poll(() => here(page)).not.toBe(inverted);
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(new URL(here(page), page.url()).href);
});

test("the campaign tags a reader landed with stay in the address through its edits", async ({
  page
}) => {
  await open(page, `/${SEED}?utm_source=news&steps=9`);
  await page.waitForTimeout(500);
  expect(here(page)).toBe(`/${SEED}?utm_source=news&steps=9`);
  await page.keyboard.press("i");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/kSEiS3qzo6dQvY-");
  const params = new URL(page.url()).searchParams;
  expect(params.get("steps")).toBe("9");
  expect(params.get("utm_source")).toBe("news");
});

test("the view's keys change the address, never the undo or the history", async ({ page }) => {
  await open(page);
  const before = await entries(page);
  await page.keyboard.press("]");
  await page.keyboard.press(".");
  await expect.poll(() => here(page)).toBe(`/${SEED}?steps=8&angle=105`);
  expect(await entries(page)).toBe(before);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("a radial palette's Appearance names and offers its angle, as every style's does", async ({
  page
}) => {
  await open(page, `/${SEED}?style=radialGradient`);
  await page.keyboard.press(".");
  await expect.poll(() => here(page)).toBe(`/${SEED}?style=radialGradient&angle=105`);
  const appearance = page.getByRole("button", { name: /^Appearance:/ });
  await expect(appearance).toHaveAccessibleName("Appearance: As saved, 105°");
  await appearance.click();
  await expect(page.locator('#appearance-menu input[aria-label="Angle"]')).toHaveValue("105°");
});

test("an entry's record of a view no address could carry is no record", async ({ page }) => {
  await open(page, `/${SEED}?steps=9`);
  // the browser hands back whatever a history entry kept
  await page.evaluate(() => {
    const opened = { style: "bogus", steps: 9999, angle: 9999, set: { style: true, angle: true } };
    History.prototype.replaceState.call(history, { ...history.state, opened }, "");
  });
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Appearance:/ })).toHaveAccessibleName(
    "Appearance: As saved"
  );
  expect(here(page)).toBe(`/${SEED}?steps=9`);
});

test("the address waits for a drag to end, however long it rests, and the route for a moment past that", async ({
  page
}) => {
  await open(page);
  const field = page.getByRole("spinbutton", { name: /^(Lightness start|Start)$/ });
  const box = await field.boundingBox();
  if (!box) throw new Error("no lightness field");
  const title = await page.title();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2, { steps: 8 });
  const picture = page.getByRole("img", { name: "The gradient" });
  const dragged = await picture.evaluate(el => getComputedStyle(el).backgroundImage);
  // past the address's rhythm and the route's rest: a drag held still is a drag
  await page.waitForTimeout(1300);
  expect(here(page)).toBe(`/${SEED}`);
  await page.mouse.up();
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  expect(await picture.evaluate(el => getComputedStyle(el).backgroundImage)).toBe(dragged);
  await expect.poll(() => page.title()).not.toBe(title);
});

test("a drag on a number is one step, however long it rests", async ({ page }) => {
  await open(page);
  const box = await page
    .getByRole("complementary", { name: "Editor" })
    .getByRole("spinbutton", { name: "Chroma" })
    .boundingBox();
  if (!box) throw new Error("no Chroma field");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2 - i * 8, y);
  await page.waitForTimeout(900);
  for (let i = 9; i <= 16; i++) await page.mouse.move(box.x + box.width / 2 - i * 8, y);
  await page.mouse.up();
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => here(page)).toBe(`/${SEED}`);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("a plot's dot dragged to a new value holds its keyframe while it moves, then gives back the hold before it", async ({
  page
}) => {
  await open(page);
  const editor = page.getByRole("complementary", { name: "Editor" });
  const chips = editor.getByRole("listbox", { name: "Keyframes" }).getByRole("option");
  const held = () => editor.locator('[role="option"][aria-selected="true"]');
  /** the center of keyframe `i`'s dot on the Chroma plot */
  const dot = async (i: number) => {
    const at = await editor.getByRole("img", { name: "Chroma", exact: true }).evaluate((svg, n) => {
      const seen = new Map<string, Element>();
      for (const c of svg.querySelectorAll(":scope > circle"))
        seen.set(`${c.getAttribute("cx")},${c.getAttribute("cy")}`, c);
      const box = [...seen.values()][n]?.getBoundingClientRect();
      return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
    }, i);
    if (!at) throw new Error(`no dot ${i}`);
    return at;
  };
  const drag = async (i: number, during?: () => Promise<void>) => {
    const { x, y } = await dot(i);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step++) await page.mouse.move(x, y - step * 5);
    await during?.();
    await page.mouse.up();
  };

  // nothing held: the drag edits the palette, shows its keyframe held as it moves, and leaves nothing held
  await expect(held()).toHaveCount(0);
  await drag(2, async () => {
    await expect(chips.nth(2)).toHaveAttribute("aria-selected", "true");
  });
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  await expect(held()).toHaveCount(0);

  // one held: a drag on another keyframe's dot gives that hold back
  await chips.nth(0).click();
  await expect(held()).toHaveCount(1);
  await drag(2);
  await expect(held()).toHaveCount(1);
  await expect(chips.nth(0)).toHaveAttribute("aria-selected", "true");
});

test("a number or a hex entered or put back keeps the keyboard on its field, whose arrows go on stepping", async ({
  page
}) => {
  await open(page);
  const start = page.getByRole("spinbutton", { name: /^(Lightness start|Start)$/ });
  await start.focus();
  await page.keyboard.type("0.8");
  await page.keyboard.press("Enter");
  await expect(start).toBeFocused();
  const entered = await start.inputValue();
  await page.keyboard.press("ArrowUp");
  await expect(start).not.toHaveValue(entered);
  const stepped = await start.inputValue();
  // a key that types takes the field again, and Escape puts its number back
  await page.keyboard.type("0.3");
  await expect(start).toHaveValue("0.3");
  await page.keyboard.press("Escape");
  await expect(start).toBeFocused();
  await expect(start).toHaveValue(stepped);
  // a keyframe held alone has its hex, which does the same
  await page.getByRole("option", { name: /^Keyframe 2,/ }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  await hex.focus();
  await page.keyboard.type("#336699");
  await page.keyboard.press("Enter");
  await expect(hex).toBeFocused();
  await expect(hex).toHaveValue("#336699");
  await page.keyboard.type("#ff0000");
  await page.keyboard.press("Escape");
  await expect(hex).toBeFocused();
  await expect(hex).toHaveValue("#336699");
  // in the Appearance menu the second Escape closes it, and its press has the keyboard back
  const appearance = page.getByRole("button", { name: /^Appearance/ });
  await appearance.click();
  const steps = page.getByRole("spinbutton", { name: "Steps" });
  await steps.focus();
  await page.keyboard.press("Escape");
  await expect(steps).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(steps).toBeHidden();
  await expect(appearance).toBeFocused();
});

test("an undo in a field with nothing typed in it is the palette's, and reaches no other field", async ({
  page
}) => {
  await open(page);
  const start = page.getByRole("spinbutton", { name: /^(Lightness start|Start)$/ });
  const opened = await start.inputValue();
  await start.focus();
  await page.keyboard.type("0.8");
  await page.keyboard.press("Enter");
  const typed = await start.inputValue();
  expect(typed).not.toBe(opened);
  await page.getByRole("option", { name: /^Keyframe 2,/ }).click();
  const hex = page.getByRole("textbox", { name: "Hex color" });
  const was = await hex.inputValue();
  await hex.click();
  // a color as a stylesheet writes it, here as in the generator
  await page.keyboard.type("rebeccapurple");
  await page.keyboard.press("Enter");
  await expect(hex).toHaveValue("#663399");
  // the field left and taken again: what it holds is the palette's, and so is the undo
  await hex.blur();
  await hex.click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(hex).toHaveValue(was);
  await expect(hex).toBeFocused();
  // the next takes back the number typed before it, whose field is read as the palette has it
  await page.keyboard.press("ControlOrMeta+z");
  await page.getByRole("option", { name: /^Keyframe 2,/ }).click();
  await expect(start).toHaveValue(opened);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(start).toHaveValue(typed);
});

test("Back leaves an edited palette in one press, and Forward brings it back with its undo", async ({
  page
}) => {
  await page.goto("/about");
  await open(page);
  await page.keyboard.press("b");
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  const first = here(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(first);
  const edited = here(page);
  await page.goBack();
  await expect.poll(() => here(page)).toBe("/about");
  await page.goForward();
  await expect.poll(() => here(page)).toBe(edited);
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe(first);
});

test("Back with an edit's address still waiting lands on the page it leaves for", async ({
  page,
  request
}) => {
  const listed = (await (await request.get("/api/collections")).json()) as {
    items: { slug: string }[];
  };
  const collection = `/${listed.items[0]?.slug}`;
  await page.goto(collection);
  // started, so the palette opens in the page
  await live(page);
  await page.locator("main article a[aria-label^='Edit ']").first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  // a document of its own, so Back reads the collection again, and slowly
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await page.route("**/api/collections/**", async route => {
    await new Promise(resolve => setTimeout(resolve, 2000));
    await route.continue();
  });
  const before = await entries(page);
  const opened = here(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(opened);
  // the address was written a moment ago, so the next edit's waits its turn
  await page.keyboard.press("i");
  await page.evaluate(() => history.back());
  await expect(page.getByRole("complementary", { name: "Editor" })).toHaveCount(0, {
    timeout: 10_000
  });
  expect(here(page)).toBe(collection);
  expect(await entries(page)).toBe(before);
});

test("an edit keeps the page where the reader scrolled it", async ({ page }) => {
  await open(page);
  const scrolled = () => page.evaluate(() => Math.round(scrollY));
  // the sheet under the picture makes the page taller than the window
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight))
    .toBeGreaterThan(300);
  await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
  await expect.poll(scrolled).toBe(300);
  // a key's edit: a new seed, a new path, written in place
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
  const inverted = here(page);
  await page.waitForTimeout(600);
  expect(await scrolled()).toBe(300);
  // a color set in the editor's side, as a reader sets one
  const start = page.getByRole("spinbutton", { name: /^(Lightness start|Start)$/ });
  await start.evaluate(field => (field as HTMLElement).focus({ preventScroll: true }));
  await page.keyboard.type("0.8");
  await page.keyboard.press("Enter");
  await expect.poll(() => here(page)).not.toBe(inverted);
  await page.waitForTimeout(600);
  expect(await scrolled()).toBe(300);
});

/* A page come back to stands where its reader left it: among the palettes like it, a good way under its first screen.
   The router scrolls there once, as the page lands, so the page is as tall by then as it was left, and no frame shows
   it at another depth. */
const WINDOWS: Record<string, BrowserContextOptions> = {
  desk: { viewport: { width: 1440, height: 900 } },
  // where a palette's name often takes a second line, which the picture over it gives up its height to
  "small desk": { viewport: { width: 1000, height: 800 } },
  phone: devices["Pixel 7"]
};
const RETURNS: {
  by: string;
  on: string;
  address?: string;
  leave: (page: Page) => Promise<void>;
}[] = [
  {
    // from one named by its colors to one with a title written for it, which says them under it
    by: "from a palette like it, changed there",
    on: "small desk",
    address: "/kQ4RjAYQ6_g?steps=6&angle=180",
    async leave(page) {
      await openLike(page);
      await page.keyboard.press("i");
      await expect(page.locator("main section[aria-labelledby] p")).toHaveCount(0);
    }
  },
  {
    by: "from a palette like it, an effect playing on both",
    on: "desk",
    address: `/${SEED}?style=silk`,
    leave: openLike
  },
  { by: "from a palette like it", on: "phone", leave: openLike },
  {
    by: "from its examples",
    on: "phone",
    async leave(page) {
      await page.locator('main a[href$="/examples"]').press("Enter");
      await expect.poll(() => here(page)).toBe(`/${SEED}/examples`);
      await expect(page.locator("[data-picture-stage]")).toHaveCount(0);
    }
  }
];
/** Down among the palettes like the one on screen, the sixth in the middle of the window. */
async function amongLike(page: Page, on: string) {
  // the palettes like it are a reader's: asked once a person has reached for the page
  if (on === "phone") await page.locator("[data-picture-stage]").tap();
  else await page.mouse.move(300, 300);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  const cards = page.getByRole("region", { name: "Similar palettes" }).locator("article");
  // eleven, after the ad in the first of the twelve cells
  await expect(cards.locator('a[aria-label^="Edit "]')).toHaveCount(11);
  await cards.nth(6).evaluate(card => card.scrollIntoView({ block: "center" }));
}
/** Opens the palette of the card in the middle of the window, whose own page starts at its top. */
async function openLike(page: Page) {
  const was = here(page);
  const cards = page.getByRole("region", { name: "Similar palettes" }).locator("article");
  await cards.nth(6).locator('a[aria-label^="Edit "]').press("Enter");
  await expect.poll(() => here(page)).not.toBe(was);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
}

for (const { by, on, address = `/${SEED}`, leave } of RETURNS)
  test(`Back to a palette's page stands where its reader left it, from the first frame that shows it: ${by}, on a ${on}`, async ({
    browser
  }) => {
    const { defaultBrowserType: _, ...options } = { defaultBrowserType: "", ...WINDOWS[on] };
    const context = await browser.newContext({ ...options, reducedMotion: "reduce" });
    await chose(context, null);
    const page = await context.newPage();
    await open(page, address);
    await amongLike(page, on);
    /* where the page and the sixth of those palettes stand as the reader leaves, and in every frame drawn since the
       page shows them again */
    await page.evaluate(() => {
      const card = () => document.querySelectorAll("main section section article")[6];
      const at = () => [scrollY, card()?.getBoundingClientRect().top].map(n => Math.round(n ?? 0));
      const name = document.querySelector("main h1")?.textContent;
      const seen = { left: [] as number[], back: [] as number[][] };
      Object.assign(window, { seen });
      addEventListener("click", () => (seen.left = at()), { capture: true, once: true });
      addEventListener("popstate", () => {
        const look = () => {
          if (document.querySelector("main h1")?.textContent === name) seen.back.push(at());
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
    });
    await leave(page);
    await page.goBack();
    const seen = () =>
      page.evaluate(
        () => (window as unknown as { seen: { left: number[]; back: number[][] } }).seen
      );
    // a second of frames: long enough for all a page used to say of its palette after it had landed
    await expect.poll(async () => (await seen()).back.length).toBeGreaterThan(60);
    const { left, back } = await seen();
    expect(left[0]).toBeGreaterThan(1000);
    expect(back.filter(at => at.join() !== left.join())).toEqual([]);
    await context.close();
  });

for (const on of ["desk", "phone"])
  test(`a palette's page loaded again goes on to where its reader left it as its sheet comes, on a ${on}`, async ({
    browser
  }) => {
    const { defaultBrowserType: _, ...options } = { defaultBrowserType: "", ...WINDOWS[on] };
    const context = await browser.newContext({ ...options, reducedMotion: "reduce" });
    await chose(context, null);
    const page = await context.newPage();
    await open(page);
    await amongLike(page, on);
    // as the browser leaves the page, whose window a test's reload takes the finger from first
    await page.evaluate(() =>
      addEventListener("pagehide", () => sessionStorage.setItem("left", String(scrollY)))
    );
    await page.reload();
    const at = () =>
      page.evaluate(() => Math.round(scrollY) - Math.round(Number(sessionStorage.getItem("left"))));
    await expect.poll(at).toBe(0);
    // the palettes like it come with no move of the reader's, and the page stays where it is as they do
    await expect(page.locator('main article a[aria-label^="Edit "]')).toHaveCount(11);
    expect(await at()).toBe(0);
    // each into a place with a card's height, whatever stands in it
    const heights = await page.evaluate(() => {
      const place = document.querySelectorAll("main section section article")[6].parentElement!;
      const was = place.offsetHeight;
      place.replaceChildren();
      return [was, place.offsetHeight];
    });
    expect(heights[1]).toBe(heights[0]);
    await context.close();
  });

test("a phone's reader at the end of a palette's page comes back to its end", async ({
  browser
}) => {
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  const context = await browser.newContext({ ...phone, reducedMotion: "reduce" });
  await chose(context, null);
  const page = await context.newPage();
  await open(page);
  await amongLike(page, "phone");
  const about = page.locator("main footer").getByRole("link", { name: "About" });
  await about.scrollIntoViewIfNeeded();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const rest = () =>
    page.evaluate(() => Math.round(document.documentElement.scrollHeight - innerHeight - scrollY));
  await expect.poll(rest).toBe(0);
  await about.press("Enter");
  await expect.poll(() => here(page)).toBe("/about");
  await page.goBack();
  // the last of the side's rows comes a while after the page has landed, over the place it was left at
  const side = page.getByRole("complementary", { name: "Editor" });
  await expect(side.getByRole("spinbutton", { name: "Travel" })).toHaveCount(1);
  await expect.poll(rest).toBe(0);
  await context.close();
});

test("the sheet asks for the palettes like this one only once it is in view", async ({ page }) => {
  const asks: URL[] = [];
  page.on("request", r => {
    const url = new URL(r.url());
    if (url.pathname === "/api/search.json") asks.push(url);
  });
  await open(page);
  // edits on the first screen ask nothing
  await page.keyboard.press("b");
  await page.keyboard.press("b");
  await page.waitForTimeout(1500);
  expect(asks).toEqual([]);
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 2000);
  // the sheet's own code comes with the scroll, which a dev server transforms as it is asked for
  await expect.poll(() => asks.length, { timeout: 30_000 }).toBe(1);
  expect(asks[0]?.searchParams.get("query")).toBe(new URL(page.url()).pathname.slice(1));
});

test("while the glass plays, the code pane holds its code: its tags, its stylesheet and its SVG, never a gradient's", async ({
  page
}) => {
  await open(page, `/${SEED}?style=glass&angle=45`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(tabs.getByRole("tab")).toHaveText([
    "Seed",
    "HTML",
    "CSS",
    "Colors",
    "Shader",
    "JSON",
    "SVG",
    "MD"
  ]);
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  await tabs.getByRole("tab", { name: "HTML" }).click();
  await expect(code).toContainText(`${SEED}.js?style=glass&amp;angle=45" async></script>`);
  await page.getByRole("tablist", { name: "Syntax" }).getByRole("tab", { name: "<link>" }).click();
  await expect(code).toContainText(`<link rel="stylesheet" href=`);
  await tabs.getByRole("tab", { name: "CSS" }).click();
  await expect(code).toContainText(`/${SEED}?style=glass&angle=45 */`);
  await expect(code).toContainText("html::before {");
  await expect(code).not.toContainText("gradient(");
  await tabs.getByRole("tab", { name: "SVG" }).click();
  await expect(code).toContainText("@keyframes");
  await tabs.getByRole("tab", { name: "MD" }).click();
  await expect(code).toContainText("- Drawn as: fluted glass, its ribs at 45 degrees");
});

test("the Shader tab writes the shader as WebGL and WebGPU pages that play it, first, and as the GLSL and WGSL they run, its code coming with the tab", async ({
  page
}) => {
  const asked = new Set<string>();
  page.on("request", request => {
    const name = /\/engine\/src\/(shader(?:-page)?\.ts)$/.exec(
      new URL(request.url()).pathname
    )?.[1];
    if (name) asked.add(name);
  });
  await open(page);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(tabs.getByRole("tab", { name: "Shader" })).toBeVisible();
  expect([...asked]).toEqual([]);
  await tabs.getByRole("tab", { name: "Shader" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  /* the WebGL page first: one copy that plays */
  await expect(code).toContainText(
    '<script type="x-shader/x-fragment" id="shader">#version 300 es'
  );
  expect([...asked].sort()).toEqual(["shader-page.ts", "shader.ts"]);
  const spellings = page.getByRole("tablist", { name: "Syntax" });
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await spellings.getByRole("tab", { name: "GLSL" }).click();
  await expect(code).toContainText("void main() {");
  await expect(code).not.toContainText("mainImage");
  await spellings.getByRole("tab", { name: "WebGPU" }).click();
  await expect(code).toContainText(`<script type="text/wgsl" id="shader">// grabient ${SEED}`);
  await expect(code).toContainText("This page needs WebGPU, which this browser does not have.");
});

test("while the glass plays, its Shader tab writes it as WebGL and WebGPU pages that play it, first, and as the GLSL and WGSL they run, each kind's code coming with its spelling", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const name = /\/engine\/src\/(glass-(?:shader|webgl|webgpu)\.ts)$/.exec(
      new URL(request.url()).pathname
    )?.[1];
    if (name) asked.push(name);
  });
  await open(page, `/${SEED}?style=glass&angle=45`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(tabs.getByRole("tab", { name: "Shader" })).toBeVisible();
  expect(asked).toEqual([]);
  await tabs.getByRole("tab", { name: "Shader" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  await expect(code).toContainText(`grabient ${SEED}`);
  await expect(code).toContainText(`/${SEED}?style=glass&angle=45`);
  await expect(code).toContainText(
    '<script type="x-shader/x-fragment" id="disc-fs">#version 300 es'
  );
  await expect(code).toContainText("const ANGLE = 45;");
  expect(asked).toEqual(["glass-webgl.ts"]);
  const spellings = page.getByRole("tablist", { name: "Syntax" });
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await spellings.getByRole("tab", { name: "GLSL" }).click();
  await expect(code).toContainText("// ==== Pass 4: glass ====");
  expect(asked).toEqual(["glass-webgl.ts"]);
  await spellings.getByRole("tab", { name: "WebGPU" }).click();
  await expect(code).toContainText("This page needs WebGPU, which this browser does not have.");
  await expect(
    page.getByText("The ribs, the colors' blur and the light, pass by pass.")
  ).toBeVisible();
  expect(asked).toEqual(["glass-webgl.ts", "glass-webgpu.ts"]);
});

test("while the blob plays, its Shader tab writes it as WebGL and WebGPU pages that play it, first, and in the GLSL and WGSL they run, each kind's code coming with its spelling", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const name = /\/engine\/src\/(blob-(?:shader|webgl|webgpu)\.ts)$/.exec(
      new URL(request.url()).pathname
    )?.[1];
    if (name) asked.push(name);
  });
  await open(page, `/${SEED}?style=blob&shape=3`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(tabs.getByRole("tab", { name: "Shader" })).toBeVisible();
  expect(asked).toEqual([]);
  await tabs.getByRole("tab", { name: "Shader" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  await expect(code).toContainText(`grabient ${SEED}`);
  await expect(code).toContainText(`/${SEED}?style=blob&shape=3`);
  await expect(code).toContainText(
    '<script type="x-shader/x-fragment" id="final-fs">#version 300 es'
  );
  await expect(code).toContainText("const SHAPE = 3;");
  expect(asked).toEqual(["blob-webgl.ts"]);
  const spellings = page.getByRole("tablist", { name: "Syntax" });
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await spellings.getByRole("tab", { name: "GLSL" }).click();
  await expect(code).toContainText("// ==== Pass 4: canvas ====");
  expect(asked).toEqual(["blob-webgl.ts"]);
  await spellings.getByRole("tab", { name: "WGSL" }).click();
  await expect(code).toContainText("@fragment");
  expect(asked).toEqual(["blob-webgl.ts", "blob-webgpu.ts"]);
  await spellings.getByRole("tab", { name: "WebGPU" }).click();
  await expect(code).toContainText("This page needs WebGPU, which this browser does not have.");
  await expect(page.getByText("The balls, their melt and the frost, pass by pass.")).toBeVisible();
  expect(asked).toEqual(["blob-webgl.ts", "blob-webgpu.ts"]);
});

for (const [kind, note] of [
  ["silk", "The dye, its folds' shade and light, in one pass."],
  ["rosette", "The petals ring by ring, the ground and the heart's glow, in one pass."]
] as const)
  test(`while the ${kind} plays, its Shader tab writes it as WebGL and WebGPU pages that play it, first, and as the GLSL and WGSL they run, each kind's code coming with its spelling`, async ({
    page
  }) => {
    const asked: string[] = [];
    page.on("request", request => {
      const name = new RegExp(`/engine/src/(${kind}-(?:shader|webgl|webgpu)\\.ts)$`).exec(
        new URL(request.url()).pathname
      )?.[1];
      if (name) asked.push(name);
    });
    await open(page, `/${SEED}?style=${kind}&angle=45&shape=7`);
    const tabs = page.getByRole("tablist", { name: "Format" });
    await tabs.scrollIntoViewIfNeeded();
    await expect(tabs.getByRole("tab", { name: "Shader" })).toBeVisible();
    expect(asked).toEqual([]);
    await tabs.getByRole("tab", { name: "Shader" }).click();
    const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
    await expect(code).toContainText(`grabient ${SEED}`);
    await expect(code).toContainText(`/${SEED}?style=${kind}&angle=45&shape=7`);
    await expect(code).toContainText(
      `<script type="x-shader/x-fragment" id="${kind}-fs">#version 300 es`
    );
    await expect(code).toContainText("const ANGLE = 45;");
    await expect(code).toContainText("const SHAPE = 7;");
    expect(asked).toEqual([`${kind}-webgl.ts`]);
    const spellings = page.getByRole("tablist", { name: "Syntax" });
    await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
    await spellings.getByRole("tab", { name: "GLSL" }).click();
    await expect(code).toContainText(`// ==== Pass 1: the ${kind} ====`);
    expect(asked).toEqual([`${kind}-webgl.ts`]);
    await spellings.getByRole("tab", { name: "WebGPU" }).click();
    await expect(code).toContainText("This page needs WebGPU, which this browser does not have.");
    await expect(page.getByText(note)).toBeVisible();
    expect(asked).toEqual([`${kind}-webgl.ts`, `${kind}-webgpu.ts`]);
    /* soft and grained: every spelling lays the finish over the frame, the page first */
    await open(page, `/${SEED}?style=${kind}&angle=45&soft=40&grain=30&shape=7`);
    await tabs.scrollIntoViewIfNeeded();
    await tabs.getByRole("tab", { name: "Shader" }).click();
    await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
    await expect(code).toContainText(`/${SEED}?style=${kind}&angle=45&soft=40&grain=30&shape=7`);
    await expect(code).toContainText("finish = finishing(gl);");
    await expect(code).toContainText("const GRAIN = 30;");
    await expect(
      page.getByText(`${note} Then its soft and grain, as the site lays them over it.`)
    ).toBeVisible();
  });

test("while the papercut plays, its Shader tab writes it as WebGL and WebGPU pages that play it, first, and as the GLSL and WGSL they run, each kind's code coming with its spelling", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const name = /\/engine\/src\/(papercut-(?:shader|webgl|webgpu)\.ts)$/.exec(
      new URL(request.url()).pathname
    )?.[1];
    if (name) asked.push(name);
  });
  const note = "The relief, then each sheet's shadows, lit cut and face, pass by pass.";
  await open(page, `/${SEED}?style=papercut&angle=45&shape=7`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await expect(tabs.getByRole("tab", { name: "Shader" })).toBeVisible();
  expect(asked).toEqual([]);
  await tabs.getByRole("tab", { name: "Shader" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  await expect(code).toContainText(`grabient ${SEED}`);
  await expect(code).toContainText(`/${SEED}?style=papercut&angle=45&shape=7`);
  await expect(code).toContainText(
    '<script type="x-shader/x-fragment" id="papercut-shade-fs">#version 300 es'
  );
  await expect(code).toContainText("const ANGLE = 45;");
  await expect(code).toContainText("const SHAPE = 7;");
  /* the field, the player's own pass */
  await expect(code).toContainText("o = floatBitsToUint(field((p - 0.5 * uSize) / uD));");
  expect(asked).toEqual(["papercut-webgl.ts"]);
  const spellings = page.getByRole("tablist", { name: "Syntax" });
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await spellings.getByRole("tab", { name: "GLSL" }).click();
  await expect(code).toContainText("// ==== Pass 1: the field ====");
  await expect(code).toContainText("// ==== Pass 2: the sheets ====");
  expect(asked).toEqual(["papercut-webgl.ts"]);
  await spellings.getByRole("tab", { name: "WebGPU" }).click();
  await expect(code).toContainText("This page needs WebGPU, which this browser does not have.");
  await expect(page.getByText(note)).toBeVisible();
  expect(asked).toEqual(["papercut-webgl.ts", "papercut-webgpu.ts"]);
  /* soft and grained: every spelling lays the finish over the frame, the page first */
  await open(page, `/${SEED}?style=papercut&angle=45&soft=40&grain=30&shape=7`);
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole("tab", { name: "Shader" }).click();
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await expect(code).toContainText(`/${SEED}?style=papercut&angle=45&soft=40&grain=30&shape=7`);
  await expect(code).toContainText("finish = finishing(gl);");
  await expect(code).toContainText("const GRAIN = 30;");
  await expect(
    page.getByText(`${note} Then its soft and grain, as the site lays them over it.`)
  ).toBeVisible();
});

test("a soft or grained picture's Shader tab writes its finish: a soft glass's pages blur and grain it after its passes, a palette's shader draws its blurred stops and its grain", async ({
  page
}) => {
  await open(page, `/${SEED}?style=glass&angle=45&soft=40&grain=30`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole("tab", { name: "Shader" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  const spellings = page.getByRole("tablist", { name: "Syntax" });
  await expect(spellings.getByRole("tab")).toHaveText(["WebGL", "WebGPU", "GLSL", "WGSL"]);
  await expect(code).toContainText(`/${SEED}?style=glass&angle=45&soft=40&grain=30`);
  await expect(code).toContainText("const finish = finishing(gl);");
  await expect(code).toContainText("const GRAIN = 30;");
  /* a speck a CSS pixel, as the stage lays it: the page hands the finish the canvas's pixels to one */
  await expect(code).toContainText("finish.layout(w, h, grainScaleOf(w));");
  await expect(
    page.getByText(
      "The ribs, the colors' blur and the light, pass by pass. Then its soft and grain, as the site lays them over it."
    )
  ).toBeVisible();
  await spellings.getByRole("tab", { name: "GLSL" }).click();
  await expect(code).toContainText("// ==== Finish 4: canvas ====");
  /* a grain alone: the glass's page lays it over its last pass */
  await open(page, `/${SEED}?style=glass&angle=45&grain=30`);
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole("tab", { name: "Shader" }).click();
  await expect(code).toContainText("const GRAIN = 30;");
  await expect(code).toContainText("grainOver");
  /* the palette's own: a soft view's blurred stops, and the grain over them */
  await open(page, `/${SEED}?style=radialSwatches&soft=40&grain=30`);
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole("tab", { name: "Shader" }).click();
  await expect(code).toContainText("const vec3 STOPS[] = vec3[](");
  await expect(code).toContainText("vec3 grainOver(vec3 c, ivec2 p) {");
  /* the page sets the speck's scale */
  await expect(code).toContainText("uniform float uGrainScale;");
  await expect(
    page.getByText(
      "The stops blurred along the line, at their places, blended in sRGB. Then its grain, a speck a CSS pixel."
    )
  ).toBeVisible();
});

test("a copy of the glass's tags the browser refuses selects them whole, its first frame written out", async ({
  page
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => Promise.reject(new Error("refused")) }
    });
    document.execCommand = () => false;
  });
  await open(page, `/${SEED}?style=glass`);
  const tabs = page.getByRole("tablist", { name: "Format" });
  await tabs.scrollIntoViewIfNeeded();
  await tabs.getByRole("tab", { name: "HTML" }).click();
  const code = page.getByRole("tabpanel", { name: /, as text$/ }).locator("code");
  await expect(code).toContainText("base64,…");
  await page.getByRole("button", { name: "Copy code" }).click();
  await expect(code).toContainText(/data:image\/webp;base64,[A-Za-z0-9+/]{1000}/);
  await expect(code).not.toContainText("base64,…");
  expect(await page.evaluate(() => getSelection()?.toString() ?? "")).toMatch(
    /^<style>[\s\S]*data:image\/webp;base64,[A-Za-z0-9+/=]+"[\s\S]*<\/script>$/
  );
});

test("Text contrast sets a sample too low for text only in the cell its line says, under the pointer or the keyboard", async ({
  page
}) => {
  await open(page);
  await page.mouse.move(200, 200);
  await page.mouse.wheel(0, 2000);
  const grid = page.getByRole("grid", { name: "Text contrast" });
  const low = grid
    .getByRole("gridcell", { name: /^#ffffff on #[0-9a-f]{6}: [\d.]+, too low for text$/ })
    .first();
  await expect(low).toHaveText("", { timeout: 30_000 });
  await low.hover();
  await expect(low).toHaveText("Aa");
  await page.mouse.move(0, 0);
  await expect(low).toHaveText("");
  await low.focus();
  await expect(low).toHaveText("Aa");
  await low.blur();
  await expect(low).toHaveText("");
  // an ink on its own color is no pair the line says
  const own = grid
    .getByRole("gridcell", { name: /^(#[0-9a-f]{6}) on \1: 1, too low for text$/ })
    .first();
  await own.hover();
  await expect(own).toHaveText("");
});

test("the palettes like this one lead with the nearest its collection holds, on Popular and on Rising", async ({
  page,
  request
}) => {
  const team = new Set(
    (
      (await (await request.get("/api/collections/nhl-team-swatches")).json()) as {
        items: { kseed: string }[];
      }
    ).items.map(item => item.kseed)
  );
  await open(page, "/kSPTe3fwAsOk8vq");
  // the palettes like it are a reader's: asked once a pointer reaches the page, never for a renderer's scroll
  await page.mouse.move(200, 200);
  const order = page.getByRole("radiogroup", { name: "Order" });
  await order.scrollIntoViewIfNeeded();
  const cards = page
    .getByRole("region", { name: "Similar palettes" })
    .locator('a[aria-label^="Edit "]');
  const mates = () =>
    cards.evaluateAll(
      (links, held) =>
        links
          .slice(0, 6)
          .filter(link =>
            held.includes(new URL((link as HTMLAnchorElement).href).pathname.slice(1))
          ).length,
      [...team]
    );
  // eleven, after the ad in the first of the twelve cells, so the rows stay whole
  await expect(cards).toHaveCount(11);
  await expect.poll(mates).toBe(6);
  await order.getByRole("radio", { name: /^Rising/ }).click();
  await expect(order.getByRole("radio", { name: /^Rising/ })).toBeChecked();
  await expect.poll(mates).toBe(6);
});

test("the picture's magnifier searches for the palettes like it: the palette alone, none of the view it is drawn in", async ({
  page
}) => {
  await open(page, `/${SEED}?style=linearSwatches&steps=5`);
  const similar = page.locator('main a[aria-label^="Palettes like "]').first();
  await expect(similar).toBeVisible();
  await expect(similar).toHaveAttribute("href", `/palettes?q=${SEED}`);
  await expect(similar).toHaveAttribute("rel", "nofollow");
  // the heading of the palettes like it under the picture leads to a search by the palette too, nofollow as well
  await page.mouse.move(200, 200);
  const order = page.getByRole("radiogroup", { name: "Order" });
  await order.scrollIntoViewIfNeeded();
  const heading = page
    .getByRole("region", { name: "Similar palettes" })
    .getByRole("link", { name: "Similar palettes", exact: true });
  await expect(heading).toHaveAttribute("rel", "nofollow");
  await page.evaluate(() => scrollTo(0, 0));
  await similar.click();
  await expect.poll(() => here(page)).toBe(`/palettes?q=${SEED}`);
  await expect(page.locator("main h1")).toHaveText(/^Palettes like /);
});

test("the order of the palettes like this one is kept for the tab, in the lists' own record", async ({
  page
}) => {
  await open(page);
  const order = page.getByRole("radiogroup", { name: "Order" });
  await order.scrollIntoViewIfNeeded();
  await expect(order.getByRole("radio", { name: "Popular" })).toBeChecked();
  await order.getByRole("radio", { name: /^Rising/ }).click();
  await expect(order.getByRole("radio", { name: /^Rising/ })).toBeChecked();
  const kept = await page.evaluate(() => sessionStorage.getItem("grabient-order"));
  expect(JSON.parse(kept ?? "null")).toMatchObject({ order: "rising" });
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  const again = page.getByRole("radiogroup", { name: "Order" });
  await again.scrollIntoViewIfNeeded();
  await expect(again.getByRole("radio", { name: /^Rising/ })).toBeChecked();
});

for (const rests of [true, false])
  test(`an edit made after the connection has gone keeps the editor, on a page that has ${rests ? "come to rest" : "just come"} and that no worker holds`, {
    tag: "@served"
  }, async ({ browser, baseURL }) => {
    const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
    const context = await browser.newContext({ ...phone, baseURL, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.goto(`/${SEED}`);
    await page.waitForFunction(() => !("$_TSR" in window));
    await page.waitForLoadState("networkidle");
    if (rests) await page.waitForTimeout(3500);
    await context.setOffline(true);
    const was = page.url();
    await page.getByRole("button", { name: "Random" }).click();
    await expect.poll(() => page.url()).not.toBe(was);
    const made = page.url();
    await page.evaluate(() => scrollTo(0, 900));
    await page.waitForTimeout(1500);
    await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
    expect(page.url()).toBe(made);
    // what had not come by then comes as the connection does
    await context.setOffline(false);
    await expect(page.getByRole("grid", { name: "Text contrast" })).toBeVisible();
    await context.close();
  });

test("the sheet opened with no connection asks for Rising's frames again once it returns", {
  tag: "@served"
}, async ({ page }) => {
  await page.goto("/palettes");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
  await open(page);
  const order = page.getByRole("radiogroup", { name: "Order" });
  const rising = order.getByRole("radio", { name: /^Rising/ });
  const asked = page.waitForRequest("**/api/frames");
  await order.scrollIntoViewIfNeeded();
  await asked;
  await expect(rising).toHaveAccessibleName("Rising");
  // an admin turned a second frame on meanwhile: the sheet offers it once it is back in view
  await page.route("**/api/frames", route => route.fulfill({ json: { frames: ["1w", "3m"] } }));
  await page.context().setOffline(false);
  await page.evaluate(() => scrollTo(0, 0));
  await order.scrollIntoViewIfNeeded();
  await expect(rising).toHaveAccessibleName(/^Rising 1w/);
});

test("a palette in the selection offers Add to collection under its check", async ({ page }) => {
  await open(page);
  const presses = page.getByRole("group", { name: "Palette actions" }).first();
  await expect(presses.getByRole("button", { name: /^Like/ })).toBeVisible();
  await expect(presses.getByLabel("Add to collection")).toHaveCount(0);
  await presses.getByRole("button", { name: "Add to selection" }).click();
  await expect(presses.getByRole("button", { name: "Remove from selection" })).toBeVisible();
  const collect = presses.getByLabel("Add to collection");
  await expect(collect).toBeVisible();
  const check = await presses.getByRole("button", { name: "Remove from selection" }).boundingBox();
  const under = await collect.boundingBox();
  if (!check || !under) throw new Error("no check or no press under it");
  expect(under.y).toBeGreaterThanOrEqual(check.y + check.height);
  expect(Math.abs(under.x - check.x)).toBeLessThanOrEqual(1);
});

test("the header's bar carries the palette from the server's render", async ({ request }) => {
  const html = await (await request.get(`/${SEED}`)).text();
  const first = /palette-static[\s\S]*?(#[0-9a-f]{6})/.exec(html)?.[1];
  expect(first).toBeTruthy();
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  expect(header).toContain(first);
});

const OLD = "/_gH0gH0gH0gH0gH0gH0gPogPogPogAAgFNgKa?style=angularGradient";
const FITTED = "/kYq5wTxGc3MlDuPtT7O58281NAs8?style=angularGradient";
// the share card the old page named
const OLD_CARD = `/api/og?seed=${OLD.slice(1).replace("?", "&v=16&")}`;

test("an old link no map holds lands on its palette with no JavaScript, by a redirect the edge keeps", {
  tag: "@served"
}, async ({ request }) => {
  // a link checker's HEAD is fitted once, and the GET after it is answered from the edge
  const moved = [
    await request.head(OLD, { maxRedirects: 0 }),
    await request.get(OLD, { maxRedirects: 0 })
  ];
  expect(
    moved.map(answer => [
      answer.status(),
      addressOf(answer.headers().location ?? ""),
      answer.headers()["cache-control"],
      answer.headers()["x-grabient-cache"]
    ])
  ).toEqual([
    [301, FITTED, "public, max-age=86400", "MISS"],
    [301, FITTED, "public, max-age=86400", "HIT"]
  ]);
  const landed = await request.get(OLD);
  expect([landed.status(), addressOf(landed.url())]).toEqual([200, FITTED]);
  const html = await landed.text();
  expect(html).toContain('class="palette-static"');
  expect(html).toMatch(/<h1 dir="auto">[^<]+<\/h1>/);
});

test("the share card an old page named leads to its palette's card", {
  tag: "@served"
}, async ({ request }) => {
  const moved = await request.get(OLD_CARD, { maxRedirects: 0 });
  expect([moved.status(), addressOf(moved.headers().location ?? "")]).toEqual([
    301,
    `/api/og?seed=${FITTED.slice(1).replace("?", "&v=k4&")}`
  ]);
  const drawn = await request.get(OLD_CARD);
  expect([drawn.status(), drawn.headers()["content-type"]]).toEqual([200, "image/png"]);
});

test("an old link the Worker does not fit is fitted in the browser, and its share card is the site's card", async ({
  page,
  request
}) => {
  // past its address's minute of fits (`oldLinkFit`) an old link is the app's page, which the browser fits; vite dev
  // keeps no answer, so each ask is a fit
  const from = {
    "CF-Connecting-IP": `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}::1`
  };
  let status = 301;
  for (let tries = 0; status === 301 && tries < 200; tries++) {
    status = (await request.get(OLD, { headers: from, maxRedirects: 0 })).status();
  }
  expect(status).toBe(404);
  // a link preview of the old page still shows a picture
  const card = await request.get(OLD_CARD, { headers: from, maxRedirects: 0 });
  expect([
    card.status(),
    addressOf(card.headers().location ?? ""),
    card.headers()["cache-control"]
  ]).toEqual([302, "/grabient.png", "public, max-age=300"]);
  const shown = await request.get(OLD_CARD, { headers: from });
  expect([shown.status(), shown.headers()["content-type"]]).toEqual([200, "image/png"]);
  await page.setExtraHTTPHeaders(from);
  // the server still answers the page, so the palette it lands on is the browser's fit
  expect((await page.goto(OLD))?.status()).toBe(404);
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  expect(here(page)).toBe(FITTED);
});

test("an old id nobody can read is a page not found, never a page named by the id", async ({
  page
}) => {
  const answer = await page.goto("/_abc1234");
  expect(answer?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByText("_abc1234")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Editor" })).toHaveCount(0);
});

test("a low laptop's window holds the whole of the editor's side, a held keyframe's hex with it", async ({
  page
}) => {
  for (const size of [
    { width: 1366, height: 650 },
    { width: 1280, height: 620 }
  ]) {
    await page.setViewportSize(size);
    await open(page, `/${SEED}?style=linearGradient`);
    await page.getByRole("option").first().click();
    const hex = page.locator("main aside").getByRole("textbox", { name: "Hex" });
    await expect(hex).toBeVisible();
    await expect
      .poll(async () => {
        const at = await hex.boundingBox();
        return at ? at.y + at.height : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(size.height);
  }
});

test("a palette is printed in its colors, and its words dark on the paper in either theme", async ({
  page
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page, `/${SEED}?style=linearGradient`);
  const theme = page.locator("html");
  await expect(theme).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "dark", media: "print" });
  for (const colors of [
    page.getByRole("img", { name: /gradient$/ }).first(),
    page.getByRole("group", { name: "Palette colors" }).getByRole("button").first()
  ])
    await expect(colors).toHaveCSS("print-color-adjust", "exact");
  await expect(page.getByRole("link", { name: "Skip to content" })).toHaveCount(0);
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await expect(theme).toHaveAttribute("data-theme", "light");
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(theme).toHaveAttribute("data-theme", "dark");
});

test("the size menu keeps its Width and Height under the header however low the window", async ({
  page
}) => {
  for (const size of [
    { width: 1366, height: 650 },
    { width: 1280, height: 620 },
    // a laptop's page read at 200%
    { width: 640, height: 360 }
  ]) {
    await page.setViewportSize(size);
    await open(page, `/${SEED}?style=linearGradient`);
    await page.getByRole("button", { name: /^Preview size/ }).click();
    const menu = page.getByRole("dialog", { name: "Preview size" });
    const [head, sheet, width] = await Promise.all([
      page.locator("header").first().boundingBox(),
      menu.boundingBox(),
      menu.getByText("Width", { exact: true }).boundingBox()
    ]);
    expect(sheet!.y).toBeGreaterThanOrEqual(head!.y + head!.height);
    expect(width!.y).toBeGreaterThanOrEqual(head!.y + head!.height);
    await expect(menu.getByRole("option").first()).toBeInViewport();
  }
});

test("the color picker is whole in a page read at 400%, by a scroll of its own, and the picture's presses stand apart there", async ({
  page
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await open(page, `/${SEED}?style=linearGradient`);
  await page.getByRole("button", { name: "Add to selection" }).first().click();
  const spots = await Promise.all(
    [
      page.getByRole("link", { name: /^Palettes like/ }).first(),
      page.getByRole("button", { name: /^Like/ }).first(),
      page.getByRole("button", { name: "Selection 1" }).first()
    ].map(press => press.boundingBox())
  );
  for (const [i, spot] of spots.entries())
    if (i) expect(spot!.x).toBeGreaterThanOrEqual(spots[i - 1]!.x + spots[i - 1]!.width);
  await page.getByRole("option").first().click();
  const coin = page.getByRole("button", { name: "Color picker", exact: true }).first();
  await coin.scrollIntoViewIfNeeded();
  await coin.click();
  const picker = page.getByRole("dialog", { name: "Color picker" });
  await expect(picker).toBeVisible();
  const box = (await picker.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(256);
  const hex = picker.getByRole("textbox", { name: "Hex color" });
  await hex.scrollIntoViewIfNeeded();
  await expect(hex).toBeInViewport();
});

test("the keyboard's focus is never behind the strip pinned under the header, and the arrows along it leave the page where it is", async ({
  page
}) => {
  await page.setViewportSize({ width: 1440, height: 790 });
  await open(page, `/${SEED}?style=linearGradient`);
  const strip = page.getByRole("group", { name: "Palette colors" });
  const like = page.locator("main li a[href]");
  await expect
    .poll(async () => {
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      return like.count();
    })
    .toBeGreaterThan(4);
  // a palette like this one, far down, and back up the page from it
  await like.last().focus();
  const foot = (await strip.boundingBox())!;
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press("Shift+Tab");
    const at = await page.evaluate(() => {
      const on = document.activeElement!;
      const box = on.getBoundingClientRect();
      const apart = on.closest('header, aside, [role="group"][aria-label="Palette colors"]');
      return apart ? null : box.bottom;
    });
    if (at !== null) expect(at).toBeGreaterThan(foot.y + foot.height);
  }
  await page.evaluate(() => scrollTo(0, 700));
  await strip
    .getByRole("button")
    .first()
    .evaluate(el => el.focus({ preventScroll: true }));
  const before = await page.evaluate(() => scrollY);
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect(strip.getByRole("button").nth(4)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

test("the selection's export screen takes the page's place, and Escape closes it", async ({
  page
}) => {
  await open(page);
  await page.getByRole("button", { name: "Add to selection" }).first().click();
  await page
    .getByRole("button", { name: /^Selection/ })
    .first()
    .click();
  await expect.poll(() => new URL(page.url()).searchParams.has("selection")).toBe(true);
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  // the editor's keys rest while the screen stands
  const opened = here(page);
  await page.keyboard.press("b");
  await page.waitForTimeout(500);
  expect(here(page)).toBe(opened);
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe(`/${SEED}`);
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
});

test("a step taken in the selection is the first an undo takes back once it closes", async ({
  page
}) => {
  await open(page);
  const presses = page.getByRole("group", { name: "Palette actions" }).first();
  await presses.getByRole("button", { name: "Add to selection" }).click();
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
  await page.keyboard.press("e");
  const edited = "/kSqF5vKzob4kSRW";
  await expect.poll(() => here(page)).toBe(edited);
  await presses.getByRole("button", { name: "Add to selection" }).click();
  const selection = page.getByRole("button", { name: /^Selection/ }).first();
  await expect(selection).toHaveAccessibleName("Selection 2");
  await selection.click();
  await page
    .getByRole("group", { name: "Export preview" })
    .first()
    .getByRole("button", { name: /^Remove .+ from selection$/ })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await expect.poll(() => here(page)).toBe(edited);
  await expect(selection).toHaveAccessibleName("Selection 1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(selection).toHaveAccessibleName("Selection 2");
  expect(here(page)).toBe(edited);
  // the edits are next, in the order they were made
  await page.keyboard.press("ControlOrMeta+z");
  await expect(selection).toHaveAccessibleName("Selection 1");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
});

test("the selection's entry keeps the palette's undo, so a reload there loses none of it", async ({
  page
}) => {
  await open(page);
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
  await page.keyboard.press("e");
  await expect.poll(() => here(page)).toBe("/kSqF5vKzob4kSRW");
  const presses = page.getByRole("group", { name: "Palette actions" }).first();
  await presses.getByRole("button", { name: "Add to selection" }).click();
  await presses.getByRole("button", { name: /^Selection/ }).click();
  await expect.poll(() => page.evaluate(() => !!history.state?.edits)).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
});

test("an admin's Mod+S in the selection's fields saves no palette", async ({ page }) => {
  // an admin's session and account copy, and a palette in the gallery, as the server would answer them
  const admin = {
    id: "e2e-admin",
    name: "Admin",
    email: "admin@grabient.test",
    emailVerified: true,
    image: null,
    username: "admin",
    createdAt: Date.UTC(2026, 6, 15)
  };
  const asked: string[] = [];
  await page.route("**/api/me/**", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/auth/get-session*", route =>
    route.fulfill({ json: { session: { id: "e2e", userId: admin.id }, user: admin } })
  );
  await page.route("**/api/me/sync", route =>
    route.fulfill({
      json: {
        cursor: 1,
        reset: true,
        likes: [],
        unliked: [],
        collections: [],
        removed: [],
        lastMutation: 0,
        results: [],
        admin: true
      }
    })
  );
  await page.route("**/api/me/palettes/*", route => {
    const seed = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    asked.push(`${route.request().method()} ${seed}`);
    return route.fulfill({ json: { seed, gallery: {}, collections: [], liked: false } });
  });
  await open(page);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await page.keyboard.press("i");
  await expect.poll(() => here(page)).toBe("/kSEiS3qzo6dQvY-");
  const presses = page.getByRole("group", { name: "Palette actions" }).first();
  await presses.getByRole("button", { name: "Add to selection" }).click();
  await presses.getByRole("button", { name: /^Selection/ }).click();
  await page.getByRole("complementary", { name: "Export" }).getByLabel("Width").click();
  await page.keyboard.press("ControlOrMeta+s");
  await page.waitForTimeout(1000);
  // the palette's standing is asked once, for the palette the page opened on
  expect(asked).toEqual([`GET ${SEED}`]);
  // in the editor's own fields it is Save
  await page.getByRole("button", { name: "Close selection" }).click();
  const side = page.getByRole("complementary", { name: "Editor" });
  await side.getByRole("option").first().click();
  await side.getByLabel("Hex color").click();
  await page.keyboard.press("ControlOrMeta+s");
  await expect.poll(() => asked).toEqual([`GET ${SEED}`, `PUT ${SEED}`]);
});

test("About's first figure is the editor's own controls over a palette of its own, with its own undo", async ({
  page
}) => {
  await page.goto("/about");
  const chips = page.getByRole("listbox", { name: "Keyframes" }).first().getByRole("option");
  const undo = page.getByRole("button", { name: "Undo" }).first();
  const reset = page.getByRole("button", { name: "Reset", includeHidden: true }).first();
  await expect(chips).toHaveCount(5);
  await expect(undo).toBeDisabled();
  await expect(reset).toBeHidden();
  const address = here(page);
  await page.getByRole("button", { name: "Add keyframe" }).first().click();
  await expect(chips).toHaveCount(6);
  await expect(undo).toBeEnabled();
  await expect(reset).toBeVisible();
  // a held keyframe's numbers are its own, as in the editor's side
  await chips.nth(1).click();
  await expect(page.getByRole("spinbutton", { name: "Lightness", exact: true })).toBeVisible();
  await expect(page.getByRole("spinbutton", { name: "Lightness start" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("spinbutton", { name: "Lightness start" }).first()).toBeVisible();
  // the figure's undo is its own: the page's address and history never move
  await page.keyboard.press("ControlOrMeta+z");
  await expect(chips).toHaveCount(5);
  await expect(undo).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(chips).toHaveCount(6);
  expect(here(page)).toBe(address);
  // Reset puts the opened palette back as one step the undo takes back
  await reset.click();
  await expect(chips).toHaveCount(5);
  await expect(reset).toBeHidden();
  await undo.click();
  await expect(chips).toHaveCount(6);
});

test("About's keys leave select all to the article, turn no hue and take no keyframe without a hold", async ({
  page
}) => {
  await page.goto("/about");
  const chips = page.getByRole("listbox", { name: "Keyframes" }).first().getByRole("option");
  await expect(chips).toHaveCount(5);
  const before = await chips.allTextContents();
  await page.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("ControlOrMeta+a");
  expect(await page.evaluate(() => getSelection()?.toString().length ?? 0)).toBeGreaterThan(100);
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Backspace");
  await page.keyboard.press(".");
  await page.keyboard.press(",");
  await expect(chips).toHaveCount(5);
  expect(await chips.allTextContents()).toEqual(before);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"];
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test("the controls follow the strip, under the first screen", async ({ page }) => {
    await open(page);
    const side = await page.getByRole("complementary", { name: "Editor" }).boundingBox();
    const art = await page.getByRole("img", { name: "The gradient" }).boundingBox();
    if (!side || !art) throw new Error("no side or picture");
    expect(side.y).toBeGreaterThanOrEqual(art.y + art.height);
    await expect(page.getByRole("spinbutton", { name: "Hue" })).toBeAttached();
  });

  test("the Appearance menu stands three across, each style over its bands and the effects beneath, every name whole", async ({
    page
  }) => {
    await open(page, `/${SEED}?style=papercut`);
    await page.getByRole("button", { name: /^Appearance/ }).tap();
    const tiles = page.locator('[class*="_tiles_"]');
    const at = async (name: string) => {
      const box = await tiles.getByRole("button", { name, exact: true }).boundingBox();
      if (!box) throw new Error(`no ${name} tile`);
      return box;
    };
    const [linear, bands, radial, angular, glass, rosette] = await Promise.all(
      ["Linear", "Linear bands", "Radial", "Angular", "Fluted glass", "Rosette"].map(at)
    );
    expect([radial.y, angular.y]).toEqual([linear.y, linear.y]);
    expect([bands.x, glass.x, rosette.x]).toEqual([linear.x, linear.x, linear.x]);
    expect(bands.y).toBeGreaterThan(linear.y);
    expect(glass.y).toBeGreaterThan(bands.y);
    expect(rosette.y).toBeGreaterThan(glass.y);
    /* no name is cut short, Papercut's and Angular's among them */
    const cut = await tiles
      .locator('[class*="_name_"]')
      .evaluateAll(names =>
        names.filter(n => n.scrollWidth > n.clientWidth + 0.5).map(n => n.textContent)
      );
    expect(cut).toEqual([]);
  });

  test("the palette's name stands at the picture's foot as the first screen's largest paint, and gives way to the presses a tap brings", async ({
    page
  }) => {
    // the page's largest paint as a reader's Chrome reports it, the element's class read as it is reported
    await page.addInitScript(() => {
      const seen: string[] = [];
      Object.assign(window, { largestPaints: seen });
      new PerformanceObserver(list => {
        for (const entry of list.getEntries())
          seen.push(String((entry as PerformanceEntry & { element?: Element }).element?.className));
      }).observe({ type: "largest-contentful-paint", buffered: true });
    });
    await open(page, `/${SEED}?steps=8`);
    const caption = page.locator('main#main [class*="_caption_"]');
    await expect(caption).toBeVisible();
    expect(await caption.textContent()).toBe((await page.title()).replace(/ \| Grabient$/, ""));
    await expect
      .poll(() =>
        page.evaluate(() => (window as { largestPaints?: string[] }).largestPaints?.at(-1) ?? "")
      )
      .toMatch(/_caption/);
    await page.getByRole("img", { name: "The gradient" }).tap();
    await expect(caption).toHaveCSS("opacity", "0");
  });

  test("the way into the selection keeps the corner at the page's foot: on the picture at rest, over the copies a tap brings, and floating once the page has moved, never two at once", async ({
    page
  }) => {
    await open(page);
    const picture = page.getByRole("img", { name: "The gradient" });
    // a tap on the picture shows its presses to a finger
    await picture.tap();
    await page.getByRole("button", { name: "Add to selection" }).first().tap();
    /* the ways in a reader sees: how far each stands from the window's edge, and from the picture's foot */
    const seen = () =>
      page.evaluate(() => {
        const foot = document.querySelector("[data-picture-stage]")!.getBoundingClientRect().bottom;
        return [...document.querySelectorAll('[data-selection="open"] button')]
          .filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          .map(el => el.getBoundingClientRect())
          .map(box => ({
            end: Math.round(innerWidth - box.right),
            foot: Math.round(foot - box.bottom),
            floor: Math.round(innerHeight - box.bottom)
          }));
      });
    /* over the row of the copies, which stand 16 from the foot, 44 tall, with 8 between */
    await expect.poll(seen).toEqual([expect.objectContaining({ end: 16, foot: 68 })]);
    // nothing stands over anything else on the picture, at the narrowest phone either
    const over = () =>
      page.evaluate(() => {
        const parts = [
          ...document.querySelectorAll(
            "[data-picture-stage] button, [data-picture-stage] a, [data-picture-stage] p"
          )
        ]
          .filter(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
          .filter(el => !el.closest('[class*="_strip_"], [class*="_formats_"]'))
          .map(el => ({ el, box: el.getBoundingClientRect() }));
        const both = (a: DOMRect, b: DOMRect) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        return parts.flatMap(({ el, box }, i) =>
          parts
            .slice(i + 1)
            .filter(other => both(box, other.box))
            .map(
              other =>
                `${el.textContent || el.ariaLabel} / ${other.el.textContent || other.el.ariaLabel}`
            )
        );
      });
    const wide = page.viewportSize()!;
    for (const width of [wide.width, 320]) {
      await page.setViewportSize({ ...wide, width });
      expect(await over()).toEqual([]);
    }
    await page.setViewportSize(wide);
    // put away, the presses leave it the corner
    await picture.tap({ position: { x: 40, y: 200 } });
    await expect.poll(seen).toEqual([expect.objectContaining({ end: 16, foot: 16 })]);
    for (const y of [2, 30, 400]) {
      await page.evaluate(top => scrollTo(0, top), y);
      await expect.poll(seen).toEqual([expect.objectContaining({ end: 16, floor: 16 })]);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(seen).toEqual([expect.objectContaining({ end: 16, foot: 16 })]);
    // and it opens the selection from there
    await page.locator('[data-picture-stage] [data-selection="open"] button >> visible=true').tap();
    await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  });

  for (const size of [
    { width: 820, height: 1080 },
    { width: 1180, height: 746 },
    { width: 844, height: 340 }
  ])
    test(`one way into the selection is on a touch screen ${size.width} by ${size.height} at every depth of a palette's page, and nothing lies over it`, async ({
      page
    }) => {
      await page.setViewportSize(size);
      await open(page, `/${SEED}?style=linearGradient`);
      await page.touchscreen.tap(size.width / 4, 200);
      await page.getByRole("button", { name: "Add to selection" }).first().tap();
      const ways = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-selection="open"] button')].flatMap(el => {
            const seen = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
            const box = el.getBoundingClientRect();
            if (!seen || box.bottom <= 0 || box.top >= innerHeight) return [];
            const points = [0.1, 0.5, 0.9].map(x =>
              document.elementFromPoint(box.left + box.width * x, box.top + box.height / 2)
            );
            return [points.every(at => el.contains(at)) ? "clear" : "covered"];
          })
        );
      // nor does it lie over the press beside it that leads down the page, and up
      const corner = page.getByRole("button", { name: /^(Scroll down|Back to top)$/ });
      for (const y of [0, 3, 60, 150, 300, 500, 1400, 99_999]) {
        await page.evaluate(top => scrollTo({ top, behavior: "instant" }), y);
        await expect.poll(ways).toEqual(["clear"]);
        if (await corner.count())
          await expect
            .poll(() =>
              corner.first().evaluate(el => {
                const box = el.getBoundingClientRect();
                return [0.1, 0.5, 0.9].every(at =>
                  el.contains(
                    document.elementFromPoint(box.left + box.width / 2, box.top + box.height * at)
                  )
                );
              })
            )
            .toBe(true);
      }
    });

  test("ten colors on a phone show their codes upright, and one copied says which it was, and that it was, across its neighbors and inside the strip", async ({
    page,
    context
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width: 390, height: 664 });
    await open(page, `/${SEED}?style=linearSwatches&steps=10`);
    const chips = page.getByRole("group", { name: "Palette colors" }).getByRole("button");
    await expect(chips).toHaveCount(10);
    const words = (i: number) => chips.nth(i).locator('[class*="_label_"]');
    for (const i of [0, 4, 9]) {
      const hex = ((await chips.nth(i).getAttribute("aria-label")) ?? "").replace("Copy ", "");
      const chip = (await chips.nth(i).boundingBox())!;
      // the code stands whole inside its chip
      await expect(words(i)).toHaveText(hex);
      const code = (await words(i).boundingBox())!;
      expect(code.height).toBeGreaterThan(code.width);
      expect(code.y).toBeGreaterThanOrEqual(chip.y);
      expect(code.y + code.height).toBeLessThanOrEqual(chip.y + chip.height);
      await chips.nth(i).tap();
      await expect(words(i)).toHaveText(new RegExp(`${hex}\\s*Copied`));
      const told = (await words(i).boundingBox())!;
      expect(told.width).toBeGreaterThan(chip.width);
      expect(told.x).toBeGreaterThanOrEqual(-0.5);
      expect(told.x + told.width).toBeLessThanOrEqual(390.5);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(hex);
      await expect(words(i)).toHaveText(hex);
    }
  });

  test("the selection's Clear stands clear of its Close, whose tap a hair low must not empty it", async ({
    page
  }) => {
    await open(page, `/${SEED}?style=linearGradient`);
    await page.getByRole("img", { name: "The gradient" }).tap();
    await page.getByRole("button", { name: "Add to selection" }).first().tap();
    await page.locator('[data-picture-stage] [data-selection="open"] button >> visible=true').tap();
    const close = page.getByRole("button", { name: "Close selection" });
    await expect(close).toBeVisible();
    for (const size of [
      { width: 390, height: 664 },
      { width: 320, height: 454 },
      { width: 844, height: 340 }
    ]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(200);
      const [above, below] = await Promise.all([
        close.boundingBox(),
        page.getByRole("button", { name: "Clear", exact: true }).boundingBox()
      ]);
      expect(below!.y - (above!.y + above!.height)).toBeGreaterThanOrEqual(12);
    }
  });

  test("Random's name has room round it in every language, on a line of its own where the other edits leave too little", async ({
    page
  }) => {
    for (const [width, lang] of [
      [390, ""],
      [412, ""],
      [390, "/de"],
      [360, "/ja"],
      [320, "/fr"]
    ] as const) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto(`${lang}/${SEED}`);
      await live(page);
      const edits = page.locator('[role="group"]:has(> [class*="_lead_"])').first();
      // the rows come one after another, each as its reader nears it
      await expect
        .poll(async () => {
          await page.evaluate(() => scrollBy(0, innerHeight / 3));
          return edits.count();
        })
        .toBe(1);
      await edits.scrollIntoViewIfNeeded();
      const room = await edits.evaluate(row => {
        const press = row.querySelector("button")!;
        const words = document.createRange();
        words.selectNodeContents(press);
        const [box, text] = [press.getBoundingClientRect(), words.getBoundingClientRect()];
        const all = [...row.querySelectorAll("button")].map(b => b.getBoundingClientRect());
        return {
          side: Math.min(text.left - box.left, box.right - text.right),
          // every press of the row stands inside it, and none over another
          inside: all.every(
            b => b.left >= row.getBoundingClientRect().left - 1 && b.right <= innerWidth - 15
          ),
          apart: all.every((a, i) =>
            all.slice(i + 1).every(b => b.left >= a.right - 1 || b.top >= a.bottom - 1)
          )
        };
      });
      expect(room.side, `${width} ${lang}`).toBeGreaterThanOrEqual(10);
      expect(room).toMatchObject({ inside: true, apart: true });
    }
  });

  test("the collections that hold a palette stand one to a line on a phone, the first beside its presses and none cut short by who brought it", async ({
    page,
    request
  }) => {
    const { items } = (await (await request.get("/api/collections")).json()) as {
      items: { slug: string }[];
    };
    /* the palette that most of the first collections hold */
    const held = new Map<string, number>();
    for (const { slug } of items.slice(0, 16)) {
      const answer = await request.get(`/${slug}.json`);
      const text = answer.ok() ? await answer.text() : "";
      for (const seed of new Set([...text.matchAll(/"seed":\s*"(k[\w-]+)"/g)].map(m => m[1]!)))
        held.set(seed, (held.get(seed) ?? 0) + 1);
    }
    const [found] = [...held].sort((x, y) => y[1] - x[1])[0] ?? [];
    if (!found) throw new Error("no collection holds a palette");
    await page.setViewportSize({ width: 360, height: 700 });
    await open(page, `/${found}?style=linearGradient`);
    await page.touchscreen.tap(120, 250);
    const names = page.getByRole("navigation", { name: "In these collections" });
    // what stands under the first screen comes as its reader nears it
    await expect
      .poll(async () => {
        await page.evaluate(() => scrollBy(0, innerHeight));
        return names.count();
      })
      .toBe(1);
    await names.scrollIntoViewIfNeeded();
    const shape = await names.evaluate(nav => {
      const links = [...nav.querySelectorAll("a")].map(a => a.getBoundingClientRect());
      const glyph = nav.querySelector("svg")!.getBoundingClientRect();
      const presses = nav
        .closest('[class*="_head_"]')!
        .querySelector('[role="group"]')!
        .getBoundingClientRect();
      const middle = (b: DOMRect) => b.top + b.height / 2;
      return {
        starts: new Set(links.map(b => Math.round(b.left))).size,
        lines: new Set(links.map(b => Math.round(b.top))).size === links.length,
        glyph: Math.abs(middle(glyph) - middle(links[0]!)) < 4,
        presses: Math.abs(middle(presses) - middle(links[0]!)) < 6,
        clear: links[0]!.right <= presses.left
      };
    });
    expect(shape).toEqual({ starts: 1, lines: true, glyph: true, presses: true, clear: true });
  });

  test("a style picked in the Appearance menu puts the menu away, and a field keeps it open", async ({
    page
  }) => {
    await open(page);
    const appearance = page.getByRole("button", { name: /^Appearance/ });
    const menu = page.locator("#appearance-menu");
    await appearance.tap();
    await expect(menu).toBeVisible();
    await menu.getByRole("button", { name: "Radial", exact: true }).tap();
    await expect(menu).toBeHidden();
    await expect(appearance).toHaveAccessibleName("Appearance: Radial");
    await appearance.tap();
    await expect(menu.getByRole("button", { name: "Radial", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    const steps = menu.getByRole("spinbutton", { name: "Steps" });
    await steps.focus();
    await page.keyboard.press("ArrowUp");
    await expect(appearance).toHaveAccessibleName(/^Appearance: Radial, \d+ steps/);
    await page.waitForTimeout(600);
    await expect(menu).toBeVisible();
  });

  test("every color keeps a target's width on the strip: sixteen stand whole, and more scroll sideways in one row, fading where more wait", async ({
    page
  }) => {
    const strip = page.getByRole("group", { name: "Palette colors" });
    const chips = strip.getByRole("button");
    const fading = () =>
      strip.evaluate(el => ({
        less: getComputedStyle(el).getPropertyValue("--less"),
        more: getComputedStyle(el).getPropertyValue("--more"),
        mask: getComputedStyle(el).maskImage !== "none"
      }));
    await open(page, `/${SEED}?style=linearSwatches&steps=16`);
    await expect(chips).toHaveCount(16);
    for (const chip of await chips.all()) await expect(chip).toBeInViewport({ ratio: 1 });
    expect((await fading()).mask).toBe(false);

    await open(page, `/${SEED}?style=linearSwatches&steps=24`);
    await expect(chips.first()).toBeVisible();
    const boxes = await chips.evaluateAll(all =>
      all.map(chip => {
        const box = chip.getBoundingClientRect();
        return { width: box.width, top: box.top };
      })
    );
    expect(boxes.length).toBeGreaterThan(16);
    expect(Math.min(...boxes.map(box => box.width))).toBeGreaterThanOrEqual(24);
    expect(new Set(boxes.map(box => Math.round(box.top))).size).toBe(1);
    await expect.poll(fading).toEqual({ less: "0", more: "1", mask: true });
    // the last color comes into view as the keyboard reaches it, and a press copies that one
    await chips.first().focus();
    await page.keyboard.press("End");
    const last = chips.last();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect.poll(fading).toEqual({ less: "1", more: "0", mask: true });
  });

  test("About's strips stand whole on a phone, and the steps figure keeps its hexes upright as it scrolls past its room", async ({
    page
  }) => {
    await page.goto("/about");
    // the Steps field takes typing once the page is the app's
    await live(page);
    const strips = page.getByRole("group", { name: "Palette colors" });
    await expect(strips).toHaveCount(3);
    for (const strip of await strips.all()) {
      await strip.scrollIntoViewIfNeeded();
      for (const chip of await strip.getByRole("button").all())
        await expect(chip).toBeInViewport({ ratio: 1 });
    }
    const steps = strips.first();
    const hexes = steps.locator("button > span:not([data-hide])");
    await expect(hexes).toHaveCount(7);
    await page.getByRole("spinbutton", { name: "Steps", exact: true }).focus();
    await page.keyboard.type("24");
    await page.keyboard.press("Enter");
    await expect(steps.getByRole("button")).toHaveCount(24);
    await expect(hexes).toHaveCount(24);
    await expect(hexes.first()).toHaveAttribute("data-vertical", "");
  });

  /** A finger on the plots, told to the browser as a touch screen tells it. */
  const onPlots = async (page: Page) => {
    await open(page);
    // the rows come one after another
    await expect(page.getByRole("spinbutton")).toHaveCount(5);
    const plots = page.locator('main svg[role="img"]:has(circle[class*="_dot_"])');
    await expect(plots).toHaveCount(3);
    await plots.nth(1).evaluate(el => el.scrollIntoView({ block: "center" }));
    const cdp = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0, at?: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }],
        ...(at ? { timestamp: at / 1000 } : {})
      });
    return {
      /** Every dot of the three plots, and the middle of its plot. */
      dots: () =>
        plots.evaluateAll(all =>
          all.flatMap(svg => {
            const { top, height } = svg.getBoundingClientRect();
            return [...svg.querySelectorAll('circle[class*="_dot_"]')].map((dot, i) => {
              const { x, y, width } = dot.getBoundingClientRect();
              return { x: x + width / 2, y: y + width / 2, mid: top + height / 2, i };
            });
          })
        ),
      depth: () => page.evaluate(() => Math.round(scrollY)),
      held: () => page.getByRole("option", { selected: true }).count(),
      /** Lands, rests, goes so far, a step a frame, and lifts. */
      pull: async (
        x: number,
        y: number,
        { dx = 0, dy = 0, rest = 120 }: { dx?: number; dy?: number; rest?: number },
        before?: () => Promise<void>
      ) => {
        await send("touchStart", x, y);
        await page.waitForTimeout(rest);
        for (let k = 1; k <= 10 && (dx || dy); k++) {
          await send("touchMove", x + (dx * k) / 10, y + (dy * k) / 10);
          await page.waitForTimeout(16);
        }
        await before?.();
        await send("touchEnd");
      },
      /** On its way up as it lands, so fast (px a millisecond) and drifting so far sideways, and told all at once, as a
          busy page is told of a swipe. */
      scroll: async (x: number, y: number, speed: number, drift = 0) => {
        const at = Date.now() - 400;
        const told = [send("touchStart", x, y, at)];
        for (let ms = 8; ms <= 320; ms += 8)
          told.push(send("touchMove", x + (drift * ms) / 320, y - ms * speed, at + ms));
        await Promise.all([...told, send("touchEnd", 0, 0, at + 330)]);
      }
    };
  };

  test("a finger pulls any dot of the plots from where it lands, near the dot and past the plot's ends too, and the page stays", async ({
    page
  }) => {
    test.setTimeout(60_000);
    const { dots, depth, held, pull } = await onPlots(page);
    await expect.poll(async () => (await dots()).length).toBe(9);
    const stood = await depth();
    for (let k = 0; k < 9; k++)
      for (const off of [0, 18]) {
        const dot = (await dots())[k]!;
        // a finger off the dot at the plot's ends is off the plot, over the page's margin
        const x = dot.i ? dot.x + off : Math.max(1, dot.x - off);
        const dy = dot.y < dot.mid ? 40 : -40;
        // on the dot a moment is enough, beside it a rest
        const rest = off ? 120 : 60;
        await pull(Math.min(x, page.viewportSize()!.width - 2), dot.y, { dy, rest }, async () => {
          // it goes with the finger, less what a finger drifts before it is seen to move
          await expect
            .poll(async () => Math.abs((await dots())[k]!.y - dot.y - dy))
            .toBeLessThan(9);
          // the ring around the fingertip widens no page
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            )
          ).toBe(0);
        });
        await expect.poll(() => here(page)).not.toBe(`/${SEED}`);
        // nothing was held before, and nothing is now
        await expect.poll(held).toBe(0);
        expect(await depth()).toBe(stood);
        await page.keyboard.press("ControlOrMeta+z");
        await expect.poll(() => here(page)).toBe(`/${SEED}`);
      }
  });

  test("a finger on its way as it lands, on a dot or by it, on a plot or a number, scrolls the page past, and holds and changes nothing", async ({
    page
  }) => {
    test.setTimeout(60_000);
    const { dots, depth, held, scroll } = await onPlots(page);
    await expect.poll(async () => (await dots()).length).toBe(9);
    const dot = async (k: number, off = 0) => {
      const { x, y } = (await dots())[k]!;
      return { x: x + off, y };
    };
    const chroma = async () => {
      const box = (await page.getByRole("spinbutton", { name: "Chroma" }).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    for (const [where, speed, drift] of [
      [() => dot(0), 1.5, 0],
      [() => dot(4), 0.2, 0],
      [() => dot(8, -18), 0.2, 0],
      [() => dot(4, 70), 0.6, -24],
      [chroma, 0.6, -24]
    ] as const) {
      const { x, y } = await where();
      const stood = await depth();
      await scroll(x, y, speed, drift);
      await expect.poll(depth).toBeGreaterThan(stood + 30);
      // the page glides on, and comes to rest
      let was = -1;
      await expect
        .poll(
          async () => {
            const before = was;
            was = await depth();
            return was === before;
          },
          { intervals: [200] }
        )
        .toBe(true);
      expect(here(page)).toBe(`/${SEED}`);
      expect(await held()).toBe(0);
      await page.evaluate(y => scrollTo(0, y), stood);
      await expect.poll(depth).toBe(stood);
    }
  });

  test("a finger's tap on a dot holds its keyframe and the next lets it go, and one along the plot from a dot holds the run", async ({
    page
  }) => {
    const { dots, held, pull } = await onPlots(page);
    const [first, second, third] = (await dots()).slice(3, 6);
    if (!first || !second || !third) throw new Error("no dots");
    await pull(second.x, second.y, { rest: 40 });
    await expect.poll(held).toBe(1);
    await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await pull(second.x, second.y, { rest: 40 });
    await expect.poll(held).toBe(0);
    await pull(first.x + 4, first.y, { dx: third.x - first.x - 8, dy: 3 });
    await expect.poll(held).toBe(3);
    expect(here(page)).toBe(`/${SEED}`);
  });

  test("two fingers spread on the panel's controls zoom the page and change nothing, on one control or two", async ({
    page
  }) => {
    type Point = { x: number; y: number };
    const box = async (control: Locator) => {
      const at = await control.boundingBox();
      if (!at) throw new Error("no control");
      return at;
    };
    const middle = async (control: Locator): Promise<Point> => {
      const at = await box(control);
      return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    };
    const field = (name: string) => (p: Page) => p.getByRole("spinbutton", { name, exact: true });
    const plot = (p: Page) => p.locator('svg[role="img"][aria-label="Chroma"]');
    /* the control brought into view, and where the two fingers land: a little apart on one control, or on two that
       stand side by side, or the Chroma field and the plot under it, the plot's finger sliding across it as they part */
    const one =
      (control: (p: Page) => Locator) =>
      async (p: Page): Promise<[Point, Point]> => {
        const at = await middle(control(p));
        return [
          { x: at.x - 16, y: at.y },
          { x: at.x + 16, y: at.y }
        ];
      };
    const chroma = (p: Page) => p.getByRole("spinbutton", { name: "Chroma" });
    const start = (p: Page) => p.getByRole("spinbutton", { name: /^(Lightness start|Start)$/ });
    const pinches: [(p: Page) => Locator, (p: Page) => Promise<[Point, Point]>][] = [
      [chroma, one(chroma)],
      [start, one(start)],
      [plot, one(plot)],
      [
        p => p.getByRole("complementary", { name: "Editor" }).getByRole("listbox"),
        one(p => p.getByRole("complementary", { name: "Editor" }).getByRole("listbox"))
      ],
      [field("Hue"), async p => [await middle(field("Hue")(p)), await middle(field("Travel")(p))]],
      [
        plot,
        async p => {
          const at = await box(plot(p));
          return [
            { x: at.x + at.width * 0.4, y: at.y - 30 },
            { x: at.x + at.width * 0.6, y: at.y + at.height / 2 }
          ];
        }
      ]
    ];
    for (const [shown, fingers] of pinches) {
      await open(page);
      await shown(page).evaluate(el => el.scrollIntoView({ block: "center" }));
      const [a, b] = await fingers(page);
      const before = here(page);
      // the rows come one after another
      await expect(page.getByRole("spinbutton")).toHaveCount(5);
      const fields = await page
        .getByRole("spinbutton")
        .evaluateAll(all => all.map(field => (field as HTMLInputElement).value));
      // both fingers land at once, then move apart along the line between them
      const cdp = await page.context().newCDPSession(page);
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const ux = (b.x - a.x) / span;
      const uy = (b.y - a.y) / span;
      const at = (d: number) => [
        { x: a.x - ux * d, y: a.y - uy * d, id: 1 },
        { x: b.x + ux * d, y: b.y + uy * d, id: 2 }
      ];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
      for (let d = 6; d <= 84; d += 6)
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(d) });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await expect.poll(() => page.evaluate(() => visualViewport?.scale ?? 1)).toBeGreaterThan(1.2);
      // what the fingers moved before the page took them goes back once they lift
      await expect.poll(() => here(page)).toBe(before);
      expect(
        await page
          .getByRole("spinbutton")
          .evaluateAll(all => all.map(field => (field as HTMLInputElement).value))
      ).toEqual(fields);
      await cdp.detach();
    }
  });
});

test("the glass's first screen is a picture the server draws once, over its colors, with no filter to paint", async ({
  page,
  request
}) => {
  const address = `/${SEED}?style=glass`;
  const html = await (await request.get(address)).text();
  const href = /<link rel="preload" as="image" href="(\/api\/still\?k=[^"]+)" fetchpriority="high">/
    .exec(html)?.[1]
    ?.replaceAll("&amp;", "&");
  expect(href).toMatch(/^\/api\/still\?k=\d+-\d+(?:-[0-9a-f]{6})+&v=\d+$/);
  // the picture over the still's field, its colors where they lie, which shows until the picture lands
  expect(html).toContain(`url("${href}") 50% 50%/cover no-repeat,url("data:image/svg+xml,`);
  expect(html).not.toContain("feDisplacementMap");

  const answered = page.waitForResponse(response => response.url().includes("/api/still?"));
  await open(page, address);
  const still = await answered;
  expect([still.status(), still.headers()["content-type"]]).toEqual([200, "image/webp"]);
  const size = await page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, href ?? "");
  expect(size).toEqual([2048, 2048]);
  // the editor's holder, which takes the first screen's place, paints it until the player covers it
  await expect
    .poll(() =>
      page
        .locator('main [data-glass-still][elementtiming="effect-still"]')
        .evaluate(holder => getComputedStyle(holder).backgroundImage)
    )
    .toContain("/api/still?k=");
});

test("the copies over the picture stand as wide after an effect is chosen as on its own page, and as narrow once it is let go", async ({
  page
}) => {
  const width = () =>
    page
      .getByRole("group", { name: "Copy", exact: true })
      .first()
      .evaluate(el => Math.round(el.getBoundingClientRect().width));
  await open(page, `/${SEED}?style=silk`);
  await live(page);
  const [silk, chips] = [
    await width(),
    page.getByRole("button", { name: /^Copy (for Figma|HTML)$/ })
  ];
  await expect(chips).toHaveCount(2);
  await open(page);
  await live(page);
  await expect(page.getByRole("button", { name: "Appearance: As saved" })).toBeVisible();
  const plain = await width();
  expect(plain).toBeLessThan(silk);
  const pick = async (name: string) => {
    await page.getByRole("button", { name: /^Appearance/ }).click();
    await page.getByRole("button", { name, exact: true }).click();
    await page.keyboard.press("Escape");
  };
  await pick("Silk");
  await expect(chips).toHaveCount(2);
  await expect.poll(width).toBe(silk);
  await pick("Linear");
  await expect(chips).toHaveCount(0);
  await expect.poll(width).toBe(plain);
});

test("the Fluted glass tile under the pointer plays the glass on the picture whatever style is chosen, and leaving the tiles gives that style back", async ({
  page
}) => {
  /* a reader whose choice is another style has the glass marked off on <html> (effectScript, effects.ts), which hides
     the first screen's glass that stands for that choice and never the editor's own: the gradient here, then the
     papercut */
  for (const [address, chosen] of [
    [`/${SEED}`, "img"],
    [`/${SEED}?style=papercut`, 'main [data-fx-still^="papercut|"]']
  ] as const) {
    await open(page, address);
    await live(page);
    await expect(page.locator("html")).toHaveAttribute("data-glass", "off");
    await page.getByRole("button", { name: /^Appearance/ }).click();
    await page.getByRole("button", { name: "Fluted glass", exact: true }).hover();
    const glass = page.locator('main [data-glass-still][elementtiming="effect-still"]');
    await expect(glass).toBeVisible();
    await page.mouse.move(10, 700);
    await expect(glass).toHaveCount(0);
    await expect(
      chosen === "img"
        ? page.getByRole("img", { name: "The gradient" })
        : page.locator(chosen).first()
    ).toBeVisible();
  }
});

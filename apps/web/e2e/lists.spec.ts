import { devices, expect, type Page, test } from "@playwright/test";
import { live } from "./live.ts";

/* The gallery's lists as a reader sets how they are drawn: the header's control, the address it writes, what the feed
   keeps through a change and the view the tab remembers. Then the home searched, which reads the collections list's
   own pages, and what a page keeps on screen when a read is cut short or fails. They read the palettes
   `pnpm db:setup` loads. */

const SEED = "kS7CQ31Do6asvY-";
const remembered = (page: Page) => page.evaluate(() => sessionStorage.getItem("grabient-view"));
/** Every error the page reports as its own from now on: a page that threw posts one. */
function reported(page: Page): string[] {
  const reports: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/client-error")
      reports.push(request.postData() ?? "");
  });
  return reports;
}
/** Has a page's own document refused as the app reads it, so the app draws the page from the API's answers, which the
    tests stand in for: the page an account's reader is given, and anyone's whose document does not come. */
const fromApi = (page: Page, ...paths: string[]) =>
  page.route(
    url => paths.includes(url.pathname),
    route => (route.request().resourceType() === "fetch" ? route.abort() : route.fallback())
  );
/** Searches from the page's own field. */
async function search(page: Page, words: string) {
  const field = page.getByRole("searchbox");
  await field.fill(words);
  await field.press("Enter");
  await expect(page).toHaveURL(new RegExp(`[?&]q=${words}$`));
}

test("a change of view keeps the pages that joined and the depth the reader scrolled to", async ({
  page
}) => {
  await page.goto("/palettes");
  await live(page);
  const feed = page.locator("[data-count]").first();
  const cards = async () => Number(await feed.getAttribute("data-count"));
  await page.mouse.move(600, 600);
  // three pages deep: a feed that let its pages go would take back only the next one
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, 1500);
        return cards();
      },
      { timeout: 20_000 }
    )
    .toBeGreaterThanOrEqual(96);
  const joined = await cards();
  await page.getByRole("button", { name: /^Appearance/ }).click();
  const depth = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Radial", exact: true }).click();
  await expect(page).toHaveURL(/\/palettes\?style=radialGradient$/);
  await expect(page.locator("article").first()).toBeVisible();
  // a page still on its way may join, and none is let go
  expect(await cards()).toBeGreaterThanOrEqual(joined);
  expect(await page.evaluate(() => scrollY)).toBe(depth);
});

test("a list scrolled shifts nothing: pages join and every box stays where it stood", async ({
  page
}) => {
  /* what the browser itself counts as the page shifting (Cumulative Layout Shift), from the page's first frame */
  await page.addInitScript(() => {
    const shifts: { value: number; moved: string[] }[] = [];
    Object.assign(window, { __shifts: shifts });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries() as unknown as {
        value: number;
        hadRecentInput: boolean;
        sources?: { node?: Node | null }[];
      }[]) {
        if (entry.hadRecentInput) continue;
        shifts.push({
          value: entry.value,
          moved: (entry.sources ?? []).map(source =>
            source.node instanceof Element ? source.node.className || source.node.tagName : ""
          )
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/palettes");
  await live(page);
  await page.mouse.move(600, 600);
  /* down past the pages that join, then back to the top: the wheel is no press, so a shift after it counts
     as a click's would not */
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, 500);
        await page.waitForTimeout(80);
        return page.evaluate(() => scrollY);
      },
      { timeout: 20_000 }
    )
    .toBeGreaterThan(3500);
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, -500);
        await page.waitForTimeout(80);
        return page.evaluate(() => scrollY);
      },
      { timeout: 20_000 }
    )
    .toBe(0);
  await page.waitForTimeout(600);
  const shifts = await page.evaluate(
    () => (window as unknown as { __shifts: { value: number; moved: string[] }[] }).__shifts
  );
  expect(shifts, JSON.stringify(shifts.slice(0, 4))).toEqual([]);
});

test("a document that opens on a list takes its view, which the wordmark leads home in", async ({
  page
}) => {
  const home = page.locator("a[data-home]");
  await page.goto("/palettes?style=linearSwatches&steps=5");
  await expect(home).toHaveAttribute("href", "/?style=linearSwatches&steps=5");
  // a list opened in every palette's own view lets it go
  await page.goto("/palettes");
  await expect.poll(() => remembered(page)).toContain('"style":"auto"');
  await expect(home).toHaveAttribute("href", "/");
});

test("the home reached in the app leaves out the links for readers without scripts, which the server's page has", async ({
  page
}) => {
  /* where scripts run a noscript holds text and no elements, in a template too as Firefox reads one: the page the app
     drew put links in one, and every reader who came home in Firefox was told that something went wrong */
  const sent = await (await page.request.get("/")).text();
  expect(sent).toMatch(/<noscript><ul>(<!--[^>]*-->)*<li><a /);
  await page.goto("/palettes");
  await live(page);
  await page.getByRole("banner").getByRole("link", { name: "Grabient, home" }).click();
  await expect(page.locator("main h1")).toHaveText("Hot palettes and collections");
  await expect(page.locator("main article").first()).toBeVisible();
  await expect(page.locator("main noscript")).toHaveCount(0);
});

test("the home searched comes whole, and so does the collections list it leads to, each asked for once", async ({
  page
}) => {
  const reports = reported(page);
  const asked: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/collections") asked.push(`list ${url.search}`);
    if (url.pathname === "/collections") asked.push(`page ${url.search}`);
  });
  await page.goto("/");
  await live(page);
  await search(page, "blue");
  await expect(page.getByRole("heading", { name: "Trending: blue" })).toBeVisible();
  // the home's page came whole, its collections with it
  expect(asked).toEqual([]);
  await page.locator('main a[href="/collections?q=blue"]').click();
  await expect(page).toHaveURL(/\/collections\?q=blue$/);
  await expect(page.locator("main h1")).toBeVisible();
  await page.waitForTimeout(500);
  expect(asked).toEqual(["page ?q=blue"]);
  expect(reports).toEqual([]);
});

test("the home shows a search cut short as its answer, and a read that fails leaves that answer standing", async ({
  page
}) => {
  await fromApi(page, "/");
  const reports = reported(page);
  const words = (url: URL) => (url.pathname === "/api/hot" ? url.searchParams.get("q") : null);
  // an allowance ran out: the route answers 429 with what the search found as its body
  await page.route(
    url => words(url) === "blue",
    route =>
      route.fulfill({
        status: 429,
        json: {
          query: "blue",
          palettes: [
            { kseed: SEED, style: "linearGradient", steps: 7, angle: 90, likes: 3, createdAt: 0 }
          ],
          tier: "vocabulary",
          limited: true,
          fetchedAt: Date.now()
        }
      })
  );
  await page.route(
    url => words(url) === "red",
    route => route.abort()
  );
  await page.goto("/");
  await live(page);
  const head = page.locator("[data-count]").first();
  const retry = page.getByRole("button", { name: "Retry" });
  await search(page, "blue");
  await expect(head).toHaveAttribute("data-count", "1");
  await expect(retry).toHaveCount(0);
  await search(page, "red");
  await expect(retry).toBeVisible();
  await expect(page.locator("main")).toContainText("Couldn't load the home page.");
  await expect(head).toHaveAttribute("data-count", "1");
  await expect(head.locator("article")).toBeVisible();
  expect(reports).toEqual([]);
});

test("a list whose read fails says so beside Retry, which reads it", async ({ page }) => {
  await fromApi(page, "/palettes/rising");
  const reports = reported(page);
  let failing = true;
  await page.route(
    url => url.pathname === "/api/palettes" && url.searchParams.get("sort") === "rising",
    route => (failing ? route.abort() : route.continue())
  );
  await page.goto("/palettes");
  await live(page);
  await page.locator('main a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(page.locator("main")).toContainText("Couldn't load palettes.");
  await expect(page.getByRole("heading", { name: "Rising", level: 2 })).toBeVisible();
  failing = false;
  await retry.click();
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "24");
  await expect(retry).toHaveCount(0);
  expect(reports).toEqual([]);
});

for (const path of ["/palettes", "/"])
  test(`${path} opened with palettes read a while ago stands as it came: nothing on it is read or drawn again`, async ({
    page
  }) => {
    // the browser's clock six minutes on: what the server read is past its five minutes
    await page.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 6 * 60_000;
    });
    const asked: string[] = [];
    page.on("request", request => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/")) asked.push(pathname);
    });
    await page.goto(path);
    await live(page);
    await expect(page.locator("main article").first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator("main p[role=status]").last()).toHaveText("");
    expect(asked).toEqual([]);
  });

/* With no connection, on the build a deploy serves. A list the service worker never kept opens from its shell: its own
   frame, with why it cannot be read in the list's place, until the connection returns and the list and its tags are
   read where they stand. So does a collection, at each of its orders. The collections' reads and the tags are answered
   here once the connection is back, so the tests stand whatever the local database holds. */
const GROUP = "e2e-gradients";
const group = {
  slug: GROUP,
  title: "End to end gradients",
  description: "",
  tags: ["blue"],
  visibility: "public",
  owner: { kind: "agent", name: "grabient" },
  itemCount: 1,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  saves: 0
};
const member = {
  style: "linearGradient",
  steps: 7,
  angle: 90,
  createdAt: 1_700_000_000_000,
  likes: 0
};
/** The collections' reads, answered with the one collection, and the tags under each search. */
async function answerReads(page: Page) {
  await page.route(
    url => url.pathname === "/api/collections",
    route => {
      const asked = new URL(route.request().url()).searchParams;
      return route.fulfill({
        json: {
          ...{ query: asked.get("q") ?? "", sort: asked.get("sort"), page: 1, limit: 24 },
          ...{ total: 1, totalPages: 1, fetchedAt: Date.now() },
          items: [{ ...group, preview: [{ seed: SEED, ...member, position: 0 }] }]
        }
      });
    }
  );
  await page.route(
    url => url.pathname === `/api/collections/${GROUP}`,
    route => route.fulfill({ json: { ...group, items: [{ kseed: SEED, ...member, position: 0 }] } })
  );
  const colors = ["#3366cc"];
  await page.route("**/api/search-suggestions?*", route =>
    route.fulfill({
      json: { suggestions: [{ label: "deep sea", href: "/", colors, query: "deep sea" }] }
    })
  );
  await page.route("**/api/collections/suggest?*", route =>
    route.fulfill({
      json: { items: [{ title: group.title, slug: GROUP, href: `/${GROUP}`, colors }] }
    })
  );
}
/** The worker in charge of a page it never kept any list from, and the connection cut. */
async function cutOff(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/about");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.context().setOffline(true);
}

for (const [path, why] of [
  ["/", "This list opens offline once you've seen it online."],
  ["/?q=blue", "This list opens offline once you've seen it online."],
  ["/palettes", "This list opens offline once you've seen it online."],
  ["/palettes/rising", "This list opens offline once you've seen it online."],
  ["/palettes?q=blue", "This list opens offline once you've seen it online."],
  ["/collections", "This list opens offline once you've seen it online."],
  ["/collections/rising", "This list opens offline once you've seen it online."],
  ["/collections?q=blue", "This list opens offline once you've seen it online."],
  [`/${GROUP}`, "This collection opens offline once you've seen it online."],
  [`/${GROUP}/rising`, "This collection opens offline once you've seen it online."]
] as const)
  test(`with no connection ${path}, never kept, stands in its frame saying why, and reads its list once the connection returns`, {
    tag: "@served"
  }, async ({ page }) => {
    const reports = reported(page);
    await cutOff(page);
    await page.goto(path);
    const main = page.locator("main");
    await expect(main.getByText("You're offline.")).toBeVisible();
    await expect(main.getByText(why)).toBeVisible();
    await expect(main).not.toContainText(/Something went wrong|Couldn't load/);
    await expect(main.getByRole("button", { name: "Retry" })).toHaveCount(0);
    // its frame: the search, the lists' row and the list's heading; a collection's orders and its title's place
    const frame = path.startsWith(`/${GROUP}`)
      ? [main.getByRole("navigation", { name: "Order" }), main.locator("h1").first()]
      : [
          page.getByRole("searchbox"),
          main.getByRole("navigation", { name: "Lists" }),
          ...(path.startsWith("/collections") ? [] : [main.locator("h2").first()])
        ];
    const tops = () =>
      Promise.all(frame.map(async part => Math.round((await part.boundingBox())?.y ?? -1)));
    const drawn = await tops();
    let loads = 0;
    page.on("load", () => loads++);
    await answerReads(page);
    await page.context().setOffline(false);
    await expect(main.locator("article").first()).toBeVisible();
    await expect(main.getByText("You're offline.")).toHaveCount(0);
    await expect(
      page.getByRole("toolbar", { name: "Tags" }).getByRole("link").first()
    ).toBeVisible();
    // the live page stands where its frame stood, and nothing loaded it again
    expect(await tops()).toEqual(drawn);
    expect(loads).toBe(0);
    expect(reports).toEqual([]);
  });

test("with no connection the page in view, refreshed after a new build's worker takes over, opens whole", {
  tag: "@served"
}, async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/palettes");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // a page the last build's worker kept as it loaded
  await page.goto("/palettes");
  await expect(page.locator("main article").first()).toBeVisible();
  /* The next build takes over: its worker installs, and as it activates deletes the last build's files, shell and pages,
     while the page in view still runs the last build's scripts. The browser's check for a new worker passes through no
     route, so the same worker stands in under a second address, once the last build's caches are gone. */
  await page.evaluate(async () => {
    for (const key of await caches.keys())
      if (/^grabient-(assets|shells|pages)-/.test(key)) await caches.delete(key);
    const taken = new Promise(resolve =>
      navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true })
    );
    await navigator.serviceWorker.register("/sw.js?next");
    await taken;
    const worker = navigator.serviceWorker.controller;
    if (worker && worker.state !== "activated")
      await new Promise(resolve =>
        worker.addEventListener("statechange", () => worker.state === "activated" && resolve(null))
      );
  });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator("main article").first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "Popular", level: 2 })).toBeVisible();
  await expect(page.locator("main").getByText("You're offline.")).toHaveCount(0);
});

test("a list plays the effect chosen in its menu, paints its stills from the first paint, and opens it", async ({
  page,
  request
}) => {
  const reports = reported(page);
  await page.goto("/palettes?style=radialSwatches&steps=9");
  await live(page);
  const appearance = page.getByRole("button", { name: /^Appearance/ });
  await appearance.click();
  await page.getByRole("button", { name: "Fluted glass", exact: true }).click();
  // the steps leave the address with the gradient, and every card plays the glass
  await expect(page).toHaveURL(/\/palettes\?style=glass$/);
  await expect(appearance).toHaveAccessibleName("Appearance: Fluted glass, 1×");
  const first = page.locator("main article").first();
  await expect(first.getByRole("img", { name: /, Fluted glass$/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // the server answers the address as it stands, its first cards' stills in its head
  const sent = await request.get("/palettes?style=glass", { maxRedirects: 0 });
  expect(sent.status()).toBe(200);
  const html = await sent.text();
  const fields = /<style id="glass-fields" data-key="([^"]*)">/.exec(html)?.[1].split(" ") ?? [];
  expect(fields.length).toBeGreaterThan(3);
  for (const key of [...html.matchAll(/<span[^>]*data-glass-still="([^"]*)"/g)].slice(0, 4))
    expect(fields).toContain(key[1]);

  // a card opens the palette playing the glass, at the canonical address the editor keeps
  const edit = first.getByRole("link", { name: /^Edit/ });
  const href = (await edit.getAttribute("href")) ?? "";
  expect(href).toMatch(/^\/k[\w-]+\?style=glass(&angle=\d+)?$/);
  await first.hover();
  await edit.click();
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe(href);
  await expect(page.getByRole("button", { name: /^Appearance/ })).toHaveAccessibleName(
    /^Appearance: Fluted glass/
  );

  // Back keeps the list's glass, and a style chosen gives back the steps the glass took the place of
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?style=glass$/);
  await expect(first.getByRole("img", { name: /, Fluted glass$/ })).toBeVisible();
  await appearance.click();
  await page.getByRole("button", { name: "Radial bands", exact: true }).click();
  await expect(page).toHaveURL(/\/palettes\?style=radialSwatches&steps=9$/);
  await expect(first.getByRole("img", { name: /swatches$/ })).toBeVisible();
  expect(reports).toEqual([]);
});

test("an effect's tile rested on in a list's menu plays it on the cards in sight, as the editor's stage does, and lets it go", async ({
  page
}) => {
  const reports = reported(page);
  await page.goto("/palettes");
  await live(page);
  const first = page.locator("main article").first().getByRole("img").first();
  const before = await first.getAttribute("aria-label");
  await page.getByRole("button", { name: /^Appearance/ }).click();
  for (const name of ["Fluted glass", "Blob", "Silk", "Rosette", "Papercut"]) {
    await page.getByRole("button", { name, exact: true }).hover();
    await expect(first).toHaveAccessibleName(new RegExp(`, ${name}$`));
  }
  /* a style's tile takes the preview's place, and the menu closed lets every preview go; the address never moved */
  await page.getByRole("button", { name: "Radial bands", exact: true }).hover();
  await expect(first).toHaveAccessibleName(/ swatches$/);
  await page.getByRole("button", { name: "Silk", exact: true }).hover();
  await expect(first).toHaveAccessibleName(/, Silk$/);
  await page.keyboard.press("Escape");
  await expect(first).toHaveAccessibleName(before ?? "");
  await expect(page).toHaveURL(/\/palettes$/);
  expect(reports).toEqual([]);
});

test("a tile pressed with the mouse goes from its preview to the choice, the look before it never shown between", async ({
  page
}) => {
  // the menu puts the keyboard on the chosen tile, which the press takes it from on its way to the click
  await page.goto("/palettes?style=linearSwatches");
  await live(page);
  const appearance = page.getByRole("button", { name: /^Appearance/ });
  await appearance.click();
  await expect(page.getByRole("button", { name: "Linear bands", exact: true })).toBeFocused();
  // the first card's picture, whichever element draws it: the server's, or the page's own as an effect wakes it
  await page.evaluate(() => {
    const drawn: string[] = [];
    Object.assign(window, { drawn });
    const read = () => {
      const el = document.querySelector<HTMLElement>("main article [role=img]");
      if (!el) return;
      const now = [el.style.backgroundImage.split("(")[0], el.querySelector("[data-kind]")]
        .map(part => (part instanceof HTMLElement ? part.dataset.kind : part))
        .filter(Boolean)
        .join(" over ");
      if (now !== drawn.at(-1)) drawn.push(now);
    };
    read();
    new MutationObserver(read).observe(document.body, {
      attributes: true,
      childList: true,
      subtree: true
    });
  });
  const drawn = () =>
    page.evaluate(() => (window as unknown as { drawn: string[] }).drawn.slice(1));
  const press = async (name: string) => {
    const box = await page.getByRole("button", { name, exact: true }).boundingBox();
    if (!box) throw new Error(`no ${name}`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await page.waitForTimeout(400);
    await page.mouse.down();
    await page.waitForTimeout(120);
    await page.mouse.up();
  };
  await press("Radial");
  await expect(page).toHaveURL(/\/palettes\?style=radialGradient$/);
  await expect(appearance).toHaveAccessibleName("Appearance: Radial");
  expect(await drawn()).toEqual(["radial-gradient"]);
  await press("Silk");
  await expect(page).toHaveURL(/\/palettes\?style=silk$/);
  await expect(appearance).toHaveAccessibleName(/^Appearance: Silk/);
  await expect.poll(drawn).toEqual(["radial-gradient", "silk"]);
});

test("a card opens the editor's glass for a reader whose own choice is the gradient", async ({
  page
}) => {
  const reports = reported(page);
  // the reader chose the gradient before, so a page whose address names no style is marked to hide the glass
  await page.addInitScript(() => {
    if (sessionStorage.getItem("kept")) return;
    sessionStorage.setItem("kept", "1");
    localStorage.setItem("grabient-effect", JSON.stringify({ kind: null, settings: {} }));
  });
  await page.goto("/palettes");
  await live(page);
  const mark = () => page.evaluate(() => document.documentElement.dataset.glass ?? null);
  expect(await mark()).toBe("off");
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Fluted glass", exact: true }).click();
  await expect(page).toHaveURL(/\/palettes\?style=glass$/);
  await page.keyboard.press("Escape");

  // a card opens the palette on the glass, and the editor's glass shows over the mark the list left
  const first = page.locator("main article").first();
  await first.hover();
  await first.getByRole("link", { name: /^Edit/ }).click();
  await expect(page).toHaveURL(/\/k[\w-]+\?style=glass(&angle=\d+)?$/);
  // the list stands until the editor can draw: the editor's own still (GlassLayer.tsx) is the one to see
  await expect.poll(mark).toBeNull();
  await expect(page.locator('main [data-glass-still][elementtiming="effect-still"]')).toBeVisible();
  expect(reports).toEqual([]);
});

test("a list playing the blob is drawn with its stills, and its lists' links keep it", async ({
  page,
  request
}) => {
  const sent = await request.get("/collections?style=blob&frost=0.5", { maxRedirects: 0 });
  expect(sent.status()).toBe(200);
  const html = await sent.text();
  const stills = /<style id="blob-still" data-key="([^"]*)">/.exec(html)?.[1].split(" ") ?? [];
  const first = /<span[^>]*data-blob-still="([^"]*)"/.exec(html)?.[1];
  expect(stills).toContain(first);
  // every blob a card shows is its palette's own, at the list's frost
  expect(stills.every(key => key.split("|")[1] === "0.5")).toBe(true);
  // another spelling of the address is redirected to this one
  const other = await request.get("/collections?frost=0.50&style=blob&steps=9", {
    maxRedirects: 0
  });
  const to = new URL(other.headers().location ?? "", "http://localhost");
  expect([other.status(), to.pathname + to.search]).toEqual([
    301,
    "/collections?style=blob&frost=0.5"
  ]);

  await page.goto("/collections?style=blob&frost=0.5");
  await live(page);
  await expect(
    page
      .locator("main article")
      .first()
      .getByRole("img", { name: /, Blob$/ })
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Lists" })
    .getByRole("link", { name: "Palettes" })
    .click();
  await expect(page).toHaveURL(/\/palettes\?style=blob&frost=0\.5$/);
  await expect(
    page
      .locator("main article")
      .first()
      .getByRole("img", { name: /, Blob$/ })
  ).toBeVisible();
});

test("a glass list draws the glass on every card in view once it idles, with no move of the reader's", async ({
  page
}) => {
  for (const path of ["/palettes?style=glass", "/collections?style=glass"]) {
    await page.goto(path);
    await live(page);
    // the still each card draws itself, on the GPU or as its SVG, where the server's ribless field stood
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const shown = [...document.querySelectorAll("main article [role=img]")].filter(card => {
              const box = card.getBoundingClientRect();
              return box.width > 0 && box.bottom > 0 && box.top < innerHeight;
            });
            const drawn = shown.filter(card => {
              const still = card.querySelector("[data-glass-still]");
              return (
                card.querySelector("canvas[data-painted]") ||
                // its SVG, whose filter the field has none of
                (still && getComputedStyle(still).backgroundImage.includes("feDisplacementMap"))
              );
            });
            return shown.length > 1 && drawn.length === shown.length;
          }),
        { timeout: 15_000 }
      )
      .toBe(true);
  }
});

test("a glass list's cards in the window never go back from the glass to their fields as they come alive, one by one or with their page", async ({
  page
}) => {
  /* the stills drawn on the GPU here too, where the tests' browser draws on its processor: its renderer is said to be
     a GPU's (motion.spec.ts). Each card in the window is followed from the first frame, by its palette, whichever
     element holds it: the card the server drew still, then its component, or the page's own, in its place */
  await page.addInitScript(() => {
    const own = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (
      this: WebGL2RenderingContext,
      p: number
    ) {
      return p === 0x9246 ? "A GPU" : own.call(this, p);
    };
    localStorage.setItem("grabient-water", "software");
    const states: Record<string, string[]> = {};
    Object.assign(window, { glassStates: states });
    const look = () => {
      for (const art of document.querySelectorAll("main article span[data-glass-still]")) {
        const box = art.getBoundingClientRect();
        if (!(box.width > 0 && box.bottom > 0 && box.top < innerHeight)) continue;
        const link = art.closest("article")?.querySelector("a[href^='/k']");
        const seed = link?.getAttribute("href")?.split("?")[0] ?? "";
        /* its ribs: the GPU's still on its canvas, or the still's SVG, whose filter the field has none of */
        const svg = getComputedStyle(art).backgroundImage.includes("feDisplacementMap");
        const now = art.querySelector("canvas[data-painted]") || svg ? "glass" : "field";
        states[seed] ??= [];
        if (states[seed].at(-1) !== now) states[seed].push(now);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const states = () =>
    page.evaluate(
      () => (window as unknown as { glassStates: Record<string, string[]> }).glassStates
    );
  await page.goto("/palettes?style=glass");
  await live(page);
  const glassy = () =>
    expect
      .poll(
        async () => {
          const all = Object.values(await states());
          return all.length > 1 && all.every(card => card.at(-1) === "glass");
        },
        { timeout: 20_000 }
      )
      .toBe(true);
  const never = async () => {
    for (const [seed, seen] of Object.entries(await states()))
      expect(seen.slice(seen.indexOf("glass")), seed).toEqual(["glass"]);
  };
  await glassy();
  // a card the pointer reaches is its component's
  for (const at of [0, 1]) {
    const card = page.locator("main article").nth(at);
    await card.hover();
    await expect(card).toHaveAttribute("data-alive", "");
  }
  await page.mouse.move(2, 2);
  await page.waitForTimeout(500);
  await never();
  // and the page its own components' once the glass is set anew, the cards at another angle glass all the same
  await page.evaluate(() => document.querySelector("main")!.setAttribute("data-was", "sent"));
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("spinbutton", { name: /^Angle/ }).focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("main[data-was]")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(500);
  await glassy();
  await never();
});

test("a glass list's Angle field keeps the keyboard through every press and follows a drag on", async ({
  page
}) => {
  await page.goto("/palettes?style=glass");
  await live(page);
  await page.getByRole("button", { name: /^Appearance/ }).click();
  const angle = page.getByRole("spinbutton", { name: /^Angle/ });
  await angle.focus();
  for (let press = 0; press < 5; press++) {
    await page.keyboard.press("ArrowUp");
    await expect(angle).toBeFocused();
  }
  // Auto stands under 0: five steps up from it are 4, which the address takes once the field rests
  await expect(angle).toHaveAttribute("aria-valuenow", "4");
  await expect(page).toHaveURL(/[?&]angle=4(&|$)/);
  await expect(angle).toBeFocused();
  // a drag across the field's box runs on with the hand, where the field drawn anew on every value let it go after a
  // step or two; a press on the focused field would type into it, so the keyboard leaves it first
  await angle.blur();
  const at = await angle.evaluate(field => {
    const box = (field.closest("[class*=scrub]") ?? field).getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  for (let step = 1; step <= 30; step++) {
    await page.mouse.move(at.x + step * 6, at.y);
    await page.waitForTimeout(16);
  }
  await page.mouse.up();
  await expect
    .poll(async () => Number(await angle.getAttribute("aria-valuenow")))
    .toBeGreaterThan(60);
});

test("a card's format strip keeps its names apart and inside the card at four and five columns", async ({
  page
}) => {
  for (const width of [1520, 1180]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/palettes?style=glass");
    await live(page);
    const card = page.locator("main article").first();
    await card.hover();
    const strip = card.getByRole("group", { name: "Copy" });
    await expect(strip).toBeVisible();
    const laid = await strip.evaluate(
      (el, cardEl) => {
        const presses = [...el.querySelectorAll("button, a")].filter(
          press => !press.closest("[data-unseen]") && press.getClientRects().length > 0
        );
        const boxes = presses.map(press => press.getBoundingClientRect());
        let overlaps = 0;
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            const [a, b] = [boxes[i], boxes[j]];
            if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5)
              overlaps += b.top < a.bottom - 0.5 ? 1 : 0;
          }
        const own = el.getBoundingClientRect();
        const card = (cardEl as Element).getBoundingClientRect();
        return {
          presses: boxes.length,
          overlaps,
          inside: own.left >= card.left && own.right <= card.right
        };
      },
      await card.elementHandle()
    );
    expect(laid.presses, `${width}`).toBeGreaterThan(4);
    expect(laid, `${width}`).toMatchObject({ overlaps: 0, inside: true });
  }
});

test("the editor's Reset gives the lists back the effect the tab had as the palette opened", async ({
  page
}) => {
  await page.goto("/palettes");
  await live(page);
  const first = page.locator("main article").first();
  await first.hover();
  await first.getByRole("link", { name: /^Edit/ }).click();
  await expect(page).toHaveURL(/\/k[\w-]+/);
  /* the editor's own corner, as a reader would see it take the header: until the palette's page has loaded the router
     keeps the list on screen, its menu with it, whose press changes the address the editor then reads as no choice of
     the reader's (the corner's still before it is inert, out of reach) */
  await expect(page.getByRole("button", { name: /^(Hide|Show) panel/ })).toBeVisible();
  const appearance = page.getByRole("button", { name: /^Appearance/ });
  await appearance.click();
  await page.getByRole("button", { name: "Blob", exact: true }).click();
  await expect(appearance).toHaveAccessibleName(/^Appearance: Blob/);
  await expect
    .poll(async () => JSON.parse((await remembered(page)) ?? "{}").effect?.kind)
    .toBe("blob");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect
    .poll(async () => JSON.parse((await remembered(page)) ?? "{}").effect ?? null)
    .toBeNull();
  // the list stands as the reader left it, with no effect the editor let go
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(page.getByRole("button", { name: /^Appearance/ })).toHaveAccessibleName(
    /^Appearance: As saved/
  );
});

test("a browser that keeps nothing of a site opens every list, and takes a palette into the selection", async ({
  page
}) => {
  const reports = reported(page);
  // what a page that reads its storage is told where a reader has blocked its cookies
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, name, {
        get() {
          throw new DOMException("The operation is insecure.", "SecurityError");
        }
      });
  });
  await page.goto("/palettes");
  await live(page);
  await page.getByRole("link", { name: "Rising", exact: true }).first().click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page.getByRole("heading", { name: "Rising", level: 2 })).toBeVisible();
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  const card = page.locator("main article").first();
  await card.hover();
  await card.getByRole("button", { name: "Add to selection" }).click();
  await expect(card.getByRole("button", { name: "Remove from selection" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Selection 1" }).first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(page.locator("main article").first()).toBeVisible();
  expect(reports).toEqual([]);
});

test("a list whose connection broke as it was opened has the searches under its field again on Retry", async ({
  page
}) => {
  await page.goto("/palettes");
  await live(page);
  let cut = true;
  await page.route(
    url => url.pathname.startsWith("/api/") || url.pathname.startsWith("/palettes"),
    route => (cut ? route.abort("connectionreset") : route.fallback())
  );
  await page.getByRole("link", { name: "Rising", exact: true }).first().click();
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  const tags = page.locator("main").getByRole("link", { name: "sunset", exact: true });
  await expect(tags).toHaveCount(0);
  // nor does their heading stand over nothing
  await expect(page.locator("main").getByText("Popular", { exact: true })).toHaveCount(1);
  cut = false;
  await retry.click();
  await expect(page.locator("main article").first()).toBeVisible();
  await expect(tags).toHaveCount(1);
});

test("a list's tab has its place from the press on, while the list is still on its way, and keeps no mark of it after", async ({
  page
}) => {
  await page.goto("/palettes");
  await live(page);
  const tab = (name: string) => page.locator("main nav").getByRole("link", { name, exact: true });
  const ink = (name: string) => tab(name).evaluate(el => getComputedStyle(el).backgroundColor);
  const clear = "rgba(0, 0, 0, 0)";
  await expect.poll(() => ink("Rising")).toBe(clear);
  let letGo = () => {};
  const held = new Promise<void>(resolve => {
    letGo = resolve;
  });
  await page.route(
    url => url.pathname === "/palettes/rising" || url.pathname === "/api/palettes",
    async route => {
      await held;
      await route.fallback();
    }
  );
  await tab("Rising").click();
  await expect.poll(() => ink("Rising")).not.toBe(clear);
  await expect.poll(() => ink("Popular")).toBe(clear);
  await expect(tab("Popular")).toHaveAttribute("aria-current", "page");
  letGo();
  await expect(tab("Rising")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-going]")).toHaveCount(0);
  // the page that was left is as it was before the press
  await page.mouse.move(2, 2);
  await page.goBack();
  await expect(tab("Popular")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("[data-going]")).toHaveCount(0);
  await expect.poll(() => ink("Popular")).not.toBe(clear);
  await expect.poll(() => ink("Rising")).toBe(clear);
});

test("Back with one of the header's menus open puts it away with the page", async ({ page }) => {
  await page.goto("/collections");
  await live(page);
  await page.getByRole("link", { name: "Palettes", exact: true }).first().click();
  await expect(page).toHaveURL(/\/palettes$/);
  const corner = page.locator("header").first();
  const expanded = corner.locator('[aria-expanded="true"]');
  await corner.getByRole("button", { name: /^Appearance/ }).click();
  await expect(page.locator("#appearance-menu")).toBeVisible();
  await expect(expanded).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(expanded).toHaveCount(0);
  await expect(page.locator("#appearance-menu")).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(/\/palettes/);
  await corner.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(expanded).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(expanded).toHaveCount(0);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"];
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });

  /* the menu is made before a finger's press, once the page idles: its tiles stand unseen */
  const made = (page: Page) =>
    expect(
      page.getByRole("button", { name: "Radial", exact: true, includeHidden: true })
    ).toHaveCount(1);
  /* what an effect's tile holds of its picture */
  const picture = (page: Page, tile: string) =>
    page
      .getByRole("button", { name: tile, exact: true, includeHidden: true })
      .locator("> span:first-child > *");

  for (const [at, words, answers] of [
    ["/palettes", "sunset", /\/palettes\?q=sunset/],
    ["/", "sunset", /\?q=sunset/],
    ["/collections", "gradients", /\/collections\?q=gradients/],
    ["/palettes?q=blue", "sunset", /\/palettes\?q=sunset/]
  ] as const)
    test(`a search sent from a phone's keyboard at ${at} lets the keyboard go, which stands over the answers`, async ({
      page
    }) => {
      await page.goto(at);
      await live(page);
      const field = page.locator('main search input[type="search"]');
      await field.tap();
      await expect(field).toBeFocused();
      await field.fill(words);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(answers);
      // and the page the answers come on leaves it down
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => document.activeElement?.localName)).not.toBe("input");
      await expect(field).toHaveValue(words);
      // taken up again it is the reader's to type on in
      await field.tap();
      await expect(field).toBeFocused();
    });

  for (const [how, turned] of [
    ["upright", false],
    ["on its side", true]
  ] as const)
    test(`a style picked in the Appearance menu of a phone ${how} puts the menu away over the cards it changed`, async ({
      page
    }) => {
      if (turned) await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await page.goto("/palettes");
      await live(page);
      const appearance = page.getByRole("button", { name: /^Appearance/ });
      const menu = page.locator("#appearance-menu");
      await appearance.tap();
      await expect(menu).toBeVisible();
      await menu.getByRole("button", { name: "Radial bands", exact: true }).tap();
      await expect(menu).toBeHidden();
      await expect(appearance).toHaveAccessibleName("Appearance: Radial bands");
      await expect.poll(() => new URL(page.url()).searchParams.get("style")).toBe("radialSwatches");
      // and the style chosen is let go the same way
      await appearance.tap();
      await menu.getByRole("button", { name: "Radial bands", exact: true }).tap();
      await expect(menu).toBeHidden();
      await expect(appearance).toHaveAccessibleName("Appearance: As saved");
    });

  test("a style's tile tapped twice picks the style and presses nothing that lay under the menu", async ({
    page
  }) => {
    await page.goto("/palettes");
    await live(page);
    const appearance = page.getByRole("button", { name: /^Appearance/ });
    const menu = page.locator("#appearance-menu");
    // each of the tiles over the page's tags and its rows of lists
    for (const style of ["Radial", "Angular bands", "Linear bands"]) {
      await appearance.tap();
      await expect(menu).toBeVisible();
      const tile = menu.getByRole("button", { name: style, exact: true });
      const box = (await tile.boundingBox())!;
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
      await page.touchscreen.tap(...at);
      await expect(menu).toBeHidden();
      await page.touchscreen.tap(...at);
      await expect(appearance).toHaveAccessibleName(`Appearance: ${style}`);
      await page.waitForTimeout(600);
      expect(new URL(page.url()).pathname).toBe("/palettes");
      expect(new URL(page.url()).searchParams.has("q")).toBe(false);
      await expect(page.locator("[data-going]")).toHaveCount(0);
    }
  });

  for (const how of ["loaded again", "let go by the phone and loaded again"] as const)
    test(`a list ${how} forty palettes deep has its reader where they were`, async ({ page }) => {
      await page.goto("/palettes");
      await live(page);
      const cards = page.locator("main article");
      await expect
        .poll(async () => {
          await page.evaluate(() => scrollBy({ top: 2000, behavior: "instant" }));
          return cards.count();
        })
        .toBeGreaterThan(44);
      await cards
        .nth(40)
        .evaluate(card => card.scrollIntoView({ block: "center", behavior: "instant" }));
      const eyes = () =>
        page.evaluate(() => {
          const card = document
            .elementFromPoint(innerWidth / 2, innerHeight / 2)
            ?.closest("article");
          return {
            palette: card?.querySelector("[data-own]")?.getAttribute("data-own") ?? "",
            top: Math.round(card?.getBoundingClientRect().top ?? 0)
          };
        });
      await page.waitForTimeout(300);
      const was = await eyes();
      expect(was.palette).not.toBe("");
      // a tab let go is told only that it is hidden
      if (how !== "loaded again")
        await page.evaluate(() => {
          Object.defineProperty(document, "visibilityState", { get: () => "hidden" });
          document.dispatchEvent(new Event("visibilitychange"));
          Storage.prototype.setItem = () => {};
        });
      await page.reload();
      await expect.poll(eyes).toEqual(was);
      await live(page);
      await page.waitForTimeout(500);
      expect(await eyes()).toEqual(was);
      await expect(page.locator("[data-mark]")).not.toHaveAttribute("style", /height/);
    });

  test("on a tablet the Appearance menu stands beside the cards and stays for the next style", async ({
    page
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto("/palettes");
    await live(page);
    const appearance = page.getByRole("button", { name: /^Appearance/ });
    const menu = page.locator("#appearance-menu");
    await appearance.tap();
    await menu.getByRole("button", { name: "Radial", exact: true }).tap();
    await expect(appearance).toHaveAccessibleName("Appearance: Radial");
    await expect.poll(() => new URL(page.url()).searchParams.get("style")).toBe("radialGradient");
    await expect(menu).toBeVisible();
  });

  for (const [at, plays, code] of [
    ["/palettes", false, /ListEffects|ListFields|EffectArt|\/(Glass|Blob|Fx)Art/],
    ["/palettes?style=silk", true, /ListFields|\/engine\/src\/(blob|glass)\.ts/]
  ] as const)
    test(`the Appearance menu made ahead at ${at} asks for no effect's code and draws no effect's tile until it is opened`, async ({
      page
    }) => {
      const asked: string[] = [];
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (code.test(path)) asked.push(path);
      });
      await page.goto(at);
      await live(page);
      await made(page);
      // past the moment the page would have asked in
      await page.waitForTimeout(1500);
      expect(asked).toEqual([]);
      await expect(picture(page, "Blob")).toHaveCount(0);
      await expect(
        page.getByRole("spinbutton", { name: "Speed", includeHidden: true })
      ).toHaveCount(0);
      const button = page.getByRole("button", { name: /^Appearance/ });
      await button.tap();
      await expect(picture(page, "Blob")).toHaveCount(1);
      expect(asked.length).toBeGreaterThan(0);
      if (plays) await expect(page.getByRole("spinbutton", { name: "Speed" })).toBeVisible();
      // put away, the tiles let their pictures go and the menu stays
      await page.getByRole("button", { name: "Close", exact: true }).tap();
      await expect(picture(page, "Blob")).toHaveCount(0);
      await made(page);
    });

  test("an effect a finger picks is drawn on the cards once, from their gradients to the effect with none empty between, and a style after it", async ({
    page
  }) => {
    const reports = reported(page);
    await page.goto("/palettes?grain=30");
    await live(page);
    const button = page.getByRole("button", { name: /^Appearance/ });
    await button.tap();
    const first = page.locator("main article").first().getByRole("img").first();
    const name = (await first.getAttribute("aria-label")) ?? "";
    // whichever element draws the first card: the server's, or the page's own as the effect wakes it
    await page.evaluate(() => {
      const seen = { names: [] as (string | null)[], empty: 0 };
      Object.assign(window, { seen });
      const read = () => {
        const el = document.querySelector<HTMLElement>("main article [role=img]");
        const says = el?.getAttribute("aria-label") ?? null;
        if (says !== seen.names.at(-1)) seen.names.push(says);
        const still = el?.querySelector<HTMLElement>("[data-fx-still]");
        if (
          !el ||
          (!el.style.background && !el.querySelector(":scope > :not([class*='_grain_'])")) ||
          (still && getComputedStyle(still).backgroundImage === "none")
        )
          seen.empty++;
      };
      read();
      new MutationObserver(read).observe(document.body, {
        attributes: true,
        childList: true,
        subtree: true
      });
    });
    await page.getByRole("button", { name: "Silk", exact: true }).tap();
    await expect(page).toHaveURL(/\/palettes\?style=silk&grain=30$/);
    await expect(button).toHaveAccessibleName(/^Appearance: Silk/);
    await expect(first.locator("[data-fx-still]")).toBeAttached();
    // the pick put the menu away
    await button.tap();
    await page.getByRole("button", { name: "Radial", exact: true }).tap();
    await expect(page).toHaveURL(/\/palettes\?style=radialGradient&grain=30$/);
    await expect(first).toHaveCSS("background-image", /^radial-gradient/);
    const seen = await page.evaluate(
      () => (window as unknown as { seen: { names: string[]; empty: number } }).seen
    );
    expect(seen).toEqual({
      names: [
        name,
        name.replace(/ (swatches|gradient)$/, ", Silk"),
        name.replace(/ swatches$/, " gradient")
      ],
      empty: 0
    });
    expect(reports).toEqual([]);
  });
});

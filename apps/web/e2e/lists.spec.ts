import { expect, type Page, test } from "@playwright/test";

/* The gallery's lists as a reader sets how they are drawn: the header's control, the address it writes, what the feed
   keeps through a change and the view the tab remembers. Then the home searched, which reads the collections list's
   own pages, and what a page keeps on screen when a read is cut short or fails. They read the palettes
   `pnpm db:setup` loads. */

const SEED = "kS7CQ31Do6asvY-";
const hydrated = (page: Page) => page.waitForFunction(() => !("$_TSR" in window));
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
  await hydrated(page);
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

test("a tile pressed with the mouse goes from its preview to the choice, the look before it never shown between", async ({
  page
}) => {
  // the menu puts the keyboard on the chosen tile, which the press takes it from on its way to the click
  await page.goto("/palettes?style=linearSwatches");
  await hydrated(page);
  const appearance = page.getByRole("button", { name: /^Appearance/ });
  await appearance.click();
  await expect(page.getByRole("button", { name: "Linear bands", exact: true })).toBeFocused();
  const picture = page.locator("main article").first().getByRole("img").first();
  await picture.evaluate(el => {
    const drawn: string[] = [];
    Object.assign(window, { drawn });
    new MutationObserver(() => {
      const now = el.style.backgroundImage.split("(")[0];
      if (now !== drawn.at(-1)) drawn.push(now);
    }).observe(el, { attributes: true, attributeFilter: ["style"] });
  });
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);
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
  await press("Angular");
  await expect(page).toHaveURL(/\/palettes\?style=angularGradient$/);
  await expect(appearance).toHaveAccessibleName("Appearance: Angular");
  expect(await drawn()).toEqual(["radial-gradient", "conic-gradient"]);
});

test("a list scrolled shifts nothing: rows leave and join the window and every box stays where it stood", async ({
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
  await hydrated(page);
  const feed = page.locator("[data-count]").first();
  await page.mouse.move(600, 600);
  /* down past the rows the window lets go, then back to the top: the wheel is no press, so a shift after it counts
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
  /* the rows above are stood in by padding, which is the grid's own, the cards' parent: on the feed around it the
     grid's box moved a row at every swap */
  const padded = await feed.evaluate(el => ({
    feed: Number.parseFloat(getComputedStyle(el).paddingTop),
    grid: Number.parseFloat(
      getComputedStyle(el.querySelector("article")!.parentElement!).paddingTop
    )
  }));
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
  expect(padded.grid).toBeGreaterThan(700);
  expect(padded.feed).toBe(0);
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
  await hydrated(page);
  await page.getByRole("banner").getByRole("link", { name: "Grabient, home" }).click();
  await expect(page.locator("main h1")).toHaveText("Hot palettes and collections");
  await expect(page.locator("main article").first()).toBeVisible();
  await expect(page.locator("main noscript")).toHaveCount(0);
});

test("the home searched reads the collections list's own page, which the list then asks for no more", async ({
  page
}) => {
  const reports = reported(page);
  const asked: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/collections") asked.push(url.search);
  });
  await page.goto("/");
  await hydrated(page);
  await search(page, "blue");
  // as the list asks: the popular order, and the words read through the model
  await expect.poll(() => asked[0]).toBe("?sort=popular&page=1&limit=24&q=blue&model=1");
  await expect(page.getByRole("heading", { name: "Trending: blue" })).toBeVisible();
  await page.locator('main a[href="/collections?q=blue"]').click();
  await expect(page).toHaveURL(/\/collections\?q=blue$/);
  await expect(page.locator("main h1")).toBeVisible();
  expect(asked.filter(query => query.includes("page=1&"))).toHaveLength(1);
  expect(reports).toEqual([]);
});

test("the home shows a search cut short as its answer, and a read that fails leaves that answer standing", async ({
  page
}) => {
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
  await hydrated(page);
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

test("a list whose read fails keeps the cards of the list before it, beside Retry", async ({
  page
}) => {
  const reports = reported(page);
  await page.route(
    url => url.pathname === "/api/palettes" && url.searchParams.get("sort") === "rising",
    route => route.abort()
  );
  await page.goto("/palettes");
  await hydrated(page);
  const feed = page.locator("[data-count]").first();
  const first = await feed.locator("article a[href]").first().getAttribute("href");
  await page.locator('main a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Couldn't load palettes.");
  await expect(feed).toHaveAttribute("data-count", "24");
  await expect(feed.locator("article a[href]").first()).toHaveAttribute("href", first ?? "");
  expect(reports).toEqual([]);
});

for (const [path, read] of [
  ["/palettes", "/api/palettes"],
  ["/", "/api/hot"]
] as const) {
  test(`${path} left until its palettes are old reads them again once, saying so while its cards stand`, async ({
    page
  }) => {
    // the browser's clock six minutes on: what the server read is past its five minutes
    await page.addInitScript(() => {
      const now = Date.now;
      Date.now = () => now() + 6 * 60_000;
    });
    const asked: string[] = [];
    await page.route(
      url => url.pathname === read,
      async route => {
        asked.push(read);
        await new Promise(resolve => setTimeout(resolve, 1500));
        await route.continue();
      }
    );
    await page.goto(path);
    const line = page.locator("main p[role=status]").last();
    await expect(line).toHaveText("Updating…");
    await expect(page.locator("main article").first()).toBeVisible();
    await expect(line).toHaveText("");
    expect(asked).toEqual([read]);
  });
}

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

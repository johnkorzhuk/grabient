import { type APIRequestContext, devices, expect, type Page, test } from "@playwright/test";
import { adminSession } from "./admin.ts";

/* A reading page (a collection, the home, the palette lists and their searches) stands as the server drew it: the
   browser draws no card of its own until one is reached, and a move takes the next page's own document. The effects a
   list plays, a soft, a grain, the looks palettes were saved in and a collection's colors stand on it as the server sent
   them too. They read the palettes `pnpm db:setup` loads. */

const hydrated = (page: Page) => page.waitForFunction(() => !("$_TSR" in window));
const card = (page: Page, at: number) => page.locator("main article").nth(at);
/** Marks the elements that stand, so a page drawn again shows. */
const mark = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll(all => {
    for (const el of all) (el as HTMLElement & { stood?: boolean }).stood = true;
  });
const standing = (page: Page, selector: string) =>
  page
    .locator(selector)
    .evaluateAll(all => all.map(el => !!(el as HTMLElement & { stood?: boolean }).stood));
/** Every read of the page's from now on, by what answers it. */
function reads(page: Page) {
  const api: string[] = [];
  const pages: string[] = [];
  page.on("request", request => {
    const { pathname, search } = new URL(request.url());
    if (pathname.startsWith("/api/auth/")) return;
    if (pathname.startsWith("/api/")) api.push(pathname + search);
    else if (request.resourceType() === "fetch" && !/\.\w+$/.test(pathname))
      pages.push(pathname + search);
  });
  return { api, pages };
}
const seedOf = (page: Page, at: number) =>
  card(page, at)
    .locator("[data-own]")
    .getAttribute("data-own")
    .then(own => own!.split(" ")[0]!);

for (const path of [
  "/",
  "/palettes",
  "/palettes/rising",
  "/palettes?q=blue",
  "/collections",
  "/collections/rising",
  "/palettes?style=silk",
  "/palettes?style=glass",
  "/palettes?soft=40&grain=30",
  "/collections?style=blob&frost=0.5",
  "/ocean-gradients?style=papercut"
])
  test(`${path} is the server's own page once the app runs, and reads nothing`, async ({
    page
  }) => {
    const asked = reads(page);
    await page.addInitScript(() => {
      new MutationObserver((_, watch) => {
        const cards = document.querySelectorAll("main article");
        if (cards.length < 4) return;
        for (const el of cards) (el as HTMLElement & { stood?: boolean }).stood = true;
        watch.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto(path);
    await hydrated(page);
    await page.waitForTimeout(500);
    expect((await standing(page, "main article")).slice(0, 4)).toEqual([true, true, true, true]);
    expect(asked).toEqual({ api: [], pages: [] });
  });

const lineOf = (page: Page) => page.locator("main p[aria-live]").first();
for (const [path, words, first] of [
  ["/palettes?page=999", "Page 999 doesn't exist.", "/palettes"],
  ["/palettes?q=blue&page=99", "Page 99 doesn't exist.", "/palettes?q=blue"],
  ["/collections?page=999", "Page 999 doesn't exist.", "/collections"],
  ["/?page=999", "Page 999 doesn't exist.", "/"],
  ["/collections?q=zzqx+qqzz", "No results.", null],
  ["/collections/rising?q=zzqx+qqzz", "No results.", null]
] as const)
  test(`${path} keeps the words the server says there, and goes on with nothing`, async ({
    page
  }) => {
    const asked = reads(page);
    await page.goto(path);
    await hydrated(page);
    const cards = await page.locator("main article").count();
    const way = page.locator("main [data-mark] + * a[href]");
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(600);
    await expect(lineOf(page)).toHaveText(words);
    await expect(page.getByRole("searchbox")).toBeVisible();
    await expect(page.locator("main article")).toHaveCount(cards);
    if (first) await expect(way).toHaveAttribute("href", first);
    else await expect(way).toHaveCount(0);
    expect(asked).toEqual({ api: [], pages: [] });
    // what the reader types says nothing of its own there
    await page.getByRole("searchbox").press("End");
    await page.keyboard.type("q");
    await page.waitForTimeout(300);
    await expect(lineOf(page)).toHaveText(words);
  });

test("a search of the collections that finds nothing says so, made inside the site too", async ({
  page
}) => {
  await page.goto("/collections");
  await hydrated(page);
  await page.getByRole("searchbox").fill("zzqx qqzz");
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/\/collections\?q=zzqx\+qqzz$/);
  await expect(lineOf(page)).toHaveText("No results.");
  await page.waitForTimeout(400);
  await expect(lineOf(page)).toHaveText("No results.");
});

test("a move takes the next page's document, and Back the page as it was left: its cards, its pages and its depth", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  // by the page's own scroll: a card under a pointer comes alive, and another stands in its place
  await page.evaluate(() => scrollTo(0, 3500));
  const feed = page.locator("[data-count]").first();
  await expect(feed).toHaveAttribute("data-count", "48", { timeout: 15_000 });
  await mark(page, "main article");
  const depth = await page.evaluate(() => scrollY);
  const asked = reads(page);
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>('main nav a[href="/palettes/rising"]')!.click();
  });
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page).toHaveTitle(/Rising/i);
  await expect(card(page, 0)).toBeVisible();
  expect(asked.pages).toEqual(["/palettes/rising"]);
  expect(asked.api).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(feed).toHaveAttribute("data-count", "48");
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(depth);
  expect(asked.pages).toEqual(["/palettes/rising"]);
});

test("a list pressed again is the page this tab read a while ago, and Rising, chosen on purpose, is read again", async ({
  page
}) => {
  await page.addInitScript(() => {
    const now = Date.now;
    const on = window as Window & { ahead?: number };
    Date.now = () => now() + (on.ahead ?? 0);
  });
  await page.goto("/palettes");
  await hydrated(page);
  const asked = reads(page);
  // by the link's own click: a pointer on its way there reads the page ahead
  const press = async (order: "Popular" | "Rising") => {
    const link = page.getByRole("navigation", { name: "Order" }).getByRole("link", { name: order });
    await link.evaluate((a: HTMLAnchorElement) => a.click());
    await expect(link).toHaveAttribute("aria-current", "page");
  };
  await press("Rising");
  await press("Popular");
  await press("Rising");
  expect(asked.pages).toEqual(["/palettes/rising"]);
  // a little over a minute on
  await page.evaluate(() => {
    (window as Window & { ahead?: number }).ahead = 70_000;
  });
  await press("Popular");
  expect(asked.pages).toEqual(["/palettes/rising"]);
  await press("Rising");
  expect(asked.pages).toEqual(["/palettes/rising", "/palettes/rising"]);
});

/** A clock the test moves on: the page is a while older than it was. */
const clock = async (page: Page) => {
  await page.addInitScript(() => {
    const now = Date.now;
    const on = window as Window & { ahead?: number };
    Date.now = () => now() + (on.ahead ?? 0);
  });
  return (ms: number) =>
    page.evaluate(ms => {
      const on = window as Window & { ahead?: number };
      on.ahead = (on.ahead ?? 0) + ms;
    }, ms);
};
/** A list in the row pressed by its own click: a pointer on its way there reads the page ahead. */
const pressList = (page: Page, name: string) =>
  page
    .locator("main nav")
    .getByRole("link", { name, exact: true })
    .evaluate((a: HTMLAnchorElement) => a.click());
/** The palettes' list in an order stands: its address is there from the press on. */
const listed = (page: Page, order: "Popular" | "Rising") =>
  expect(page.getByRole("heading", { name: order, level: 2 })).toBeVisible();
/** Reads a list down to its third page, and says the depth. */
const readDown = async (page: Page) => {
  const feed = page.locator("[data-count]").first();
  await expect
    .poll(
      async () => {
        await page.evaluate(() => scrollBy(0, 900));
        return Number(await feed.getAttribute("data-count"));
      },
      { timeout: 15_000 }
    )
    .toBeGreaterThanOrEqual(72);
  await page.waitForTimeout(300);
  return page.evaluate(() => scrollY);
};
/** How many palettes the list holds, once its reader has gone down it: a like made meanwhile may move one between two pages
    of a list as they join, which is shown once. */
const heldBy = async (page: Page) => {
  const count = await page.locator("[data-count]").first().getAttribute("data-count");
  expect(Number(count)).toBeGreaterThan(48);
  return count!;
};

test("Back returns to Rising as it was left, whatever a pointer has passed over since", async ({
  page
}) => {
  const later = await clock(page);
  await page.goto("/palettes/rising");
  await hydrated(page);
  const depth = await readDown(page);
  const count = await heldBy(page);
  await mark(page, "main article");
  await later(11_000);
  await pressList(page, "Popular");
  await listed(page, "Popular");
  const asked = reads(page);
  // it rests on Rising, which is read ahead of a press that never comes
  await page.locator('main nav a[href="/palettes/rising"]').hover();
  await expect.poll(() => asked.pages).toEqual(["/palettes/rising"]);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", count);
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(depth);
});

test("Rising read again leaves the page an earlier entry of the history has, one Back after another or two at once", async ({
  page
}) => {
  const later = await clock(page);
  await page.goto("/palettes/rising");
  await hydrated(page);
  const depth = await readDown(page);
  const count = await heldBy(page);
  await mark(page, "main article");
  await later(11_000);
  await pressList(page, "Popular");
  await listed(page, "Popular");
  await pressList(page, "Rising");
  await listed(page, "Rising");
  // the one read again is another page, from its top
  await expect(page.locator("main article")).toHaveCount(24);
  expect((await standing(page, "main article")).some(Boolean)).toBe(false);
  const asLeft = async () => {
    await listed(page, "Rising");
    await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", count);
    expect((await standing(page, "main article")).every(Boolean)).toBe(true);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(depth);
  };
  await page.goBack();
  await listed(page, "Popular");
  await page.goBack();
  await asLeft();
  await page.goForward();
  await listed(page, "Popular");
  await page.goForward();
  await listed(page, "Rising");
  await expect(page.locator("main article")).toHaveCount(24);
  // over the list between, to the entry of the same address
  await page.evaluate(() => history.go(-2));
  await asLeft();
});

test("a list pressed after five minutes is read again, and Back finds the one that was left", async ({
  page
}) => {
  const later = await clock(page);
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  await pressList(page, "Collections");
  await expect(page.locator("main [data-group]").first()).toBeVisible();
  await later(45 * 60_000);
  const asked = reads(page);
  await pressList(page, "Palettes");
  await listed(page, "Popular");
  expect(asked.pages).toEqual(["/palettes"]);
  expect((await standing(page, "main article")).some(Boolean)).toBe(false);
  await page.goBack();
  await expect(page.locator("main [data-group]").first()).toBeVisible();
  await page.goBack();
  await listed(page, "Popular");
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  expect(asked.pages).toEqual(["/palettes"]);
});

test("a list whose end an engine calls near, while its own numbers have it far, reads no page more", async ({
  page
}) => {
  // Safari's engine says so of a page that has just come, going by the depth of the one before it
  await page.addInitScript(() => {
    const near = (entry: IntersectionObserverEntry) =>
      new Proxy(entry, {
        get: (at, name) => (name === "isIntersecting" ? true : Reflect.get(at, name))
      });
    window.IntersectionObserver = class extends IntersectionObserver {
      constructor(seen: IntersectionObserverCallback, how?: IntersectionObserverInit) {
        super(
          (entries, self) =>
            seen(
              entries.map(entry => (entry.target.matches("[data-mark]") ? near(entry) : entry)),
              self
            ),
          how
        );
      }
    };
  });
  await page.goto("/palettes");
  await hydrated(page);
  const asked = reads(page);
  await page.waitForTimeout(800);
  expect(asked.pages).toEqual([]);
  await page.evaluate(() => scrollTo(0, 3500));
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "48");
  expect(asked.pages).toEqual(["/palettes?page=2"]);
});

test("pages read ahead take the place of none a reader can go back to, and a pointer that passes a link reads nothing", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  await pressList(page, "Collections");
  await expect(page.locator("main [data-group]").first()).toBeVisible();
  const asked = reads(page);
  const titles = page.locator("main [data-group] h2 a");
  // crossed on its way down the page
  for (const title of (await titles.all()).slice(0, 3)) {
    const box = (await title.boundingBox())!;
    if (box.y < 60 || box.y > 700) continue;
    await page.mouse.move(box.x + 5, box.y + box.height / 2);
    await page.mouse.move(box.x + 5, box.y + box.height + 60);
  }
  await page.waitForTimeout(400);
  expect(asked.pages).toEqual([]);
  // rested on, more of them than this tab keeps pages
  for (let at = 0; at < 14; at++) {
    await titles.nth(at).scrollIntoViewIfNeeded();
    await titles.nth(at).hover();
    await expect.poll(() => asked.pages.length).toBe(at + 1);
  }
  await page.evaluate(() => history.back());
  await listed(page, "Popular");
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  expect(asked.pages).toHaveLength(14);
});

test("a page whose document is refused is drawn from its own reads instead", async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  await page.route(
    url => url.pathname === "/palettes/rising",
    route => route.fulfill({ status: 503, body: "" })
  );
  await page.locator('main nav a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "24");
});

test("an iPhone that stays on iOS 15, which has no way of its own to give a read up, goes on with a list, in another order and with a search", async ({
  page
}) => {
  await page.addInitScript(() => {
    for (const way of ["timeout", "any"])
      delete (AbortSignal as unknown as Record<string, unknown>)[way];
  });
  await page.goto("/palettes");
  await hydrated(page);
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.locator("main article").count()).toBeGreaterThan(24);
  }).toPass();
  await page.evaluate(() => scrollTo(0, 0));
  await page.locator('main nav a[href="/palettes/rising"]').click();
  // the page itself, which comes a moment after its address: words typed before it would go with the page that leaves
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Rising/);
  await expect(page.locator("main article").first()).toBeVisible();
  const field = page.getByRole("searchbox").first();
  await field.fill("blue");
  await field.press("Enter");
  await page.waitForURL(/q=blue/);
  await expect(page.locator("main article").first()).toBeVisible();
});

test("a reader who scrolls before the app has started stays where they are", async ({ page }) => {
  await page.addInitScript(() => {
    new PerformanceObserver(() => scrollTo(0, 500)).observe({ type: "paint", buffered: true });
  });
  await page.goto("/palettes");
  await hydrated(page);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => scrollY)).toBe(500);
});

/** Has the site's answers at a path come as another build's. */
const redeployed = (page: Page, path: string) =>
  page.route(
    url => url.pathname === path,
    async route => {
      if (route.request().resourceType() !== "fetch") return route.fallback();
      const response = await route.fetch();
      const headers = { ...response.headers(), "server-timing": 'build;desc="another"' };
      return route.fulfill({ response, headers });
    }
  );

test("after a deploy a move loads its page whole, and a list ends at its link to the next page", async ({
  page
}) => {
  await redeployed(page, "/palettes");
  await redeployed(page, "/palettes/rising");
  await page.goto("/palettes");
  await hydrated(page);
  await page.evaluate(() => {
    (window as { kept?: boolean }).kept = true;
    scrollTo(0, 3500);
  });
  await expect(page.locator('main a[href="/palettes?page=2"]')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "24");
  await page.locator('main nav a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  // asked while the page loads, a page that is going has no answer
  await expect.poll(() => page.evaluate(() => "kept" in window).catch(() => true)).toBe(false);
  await expect(page.locator("main article")).toHaveCount(24);
});

/** Keeps a piece of the app's code back from the document a tab opened with, for as many asks as `times`: all of them
    where a deploy has taken its file away, which the site then says. Tells how often it was asked for, and how many
    documents the tab has loaded. */
async function keptBack(page: Page, code: RegExp, times = Number.POSITIVE_INFINITY) {
  const seen = { asked: 0, documents: 0 };
  page.on("request", request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) seen.documents++;
  });
  await page.route(code, route =>
    seen.documents === 1 && ++seen.asked <= times ? route.abort() : route.continue()
  );
  if (times === Number.POSITIVE_INFINITY) await redeployed(page, "/api/build");
  return seen;
}
const editor = (page: Page) => page.getByRole("complementary", { name: "Editor" });
/* two documents of a palette's page, which a dev server that has transformed nothing yet takes its time over */
const PATIENT = { timeout: 25_000 };

test("a palette whose page's code a deploy has taken away is loaded whole", async ({ page }) => {
  const seen = await keptBack(page, /features\/editor\/page\.ts/);
  await page.goto("/palettes");
  await hydrated(page);
  const link = card(page, 1).locator('a[aria-label^="Edit "]');
  const { pathname } = new URL((await link.getAttribute("href"))!, page.url());
  await link.evaluate(el => (el as HTMLElement).click());
  await expect(editor(page)).toBeVisible(PATIENT);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(pathname);
  expect(seen.asked).toBeGreaterThan(0);
  expect(seen.documents).toBe(2);
});

test("a palette whose page's code fails once, the site being the same, is asked for again and opens in its place", async ({
  page
}) => {
  const seen = await keptBack(page, /features\/editor\/page\.ts/, 1);
  await page.goto("/palettes");
  await hydrated(page);
  await card(page, 1)
    .locator('a[aria-label^="Edit "]')
    .evaluate(el => (el as HTMLElement).click());
  await expect(editor(page)).toBeVisible(PATIENT);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(seen.asked).toBeGreaterThan(1);
  // nobody on their way to another page meanwhile was led back by a page loaded again
  expect(seen.documents).toBe(1);
});

test("an account's list whose code a deploy has taken away is loaded whole", async ({
  page,
  context,
  baseURL
}) => {
  await context.addCookies([{ ...adminSession(), url: baseURL! }]);
  const seen = await keptBack(page, /features\/collections\/ListAt\.tsx/);
  await page.goto("/palettes");
  await hydrated(page);
  // the account's own page has taken the server's place: it draws a window of the list, and the next list from its code
  await expect.poll(() => page.locator("main article").count()).toBeLessThan(24);
  await page.locator('main nav a[href="/collections"]').first().click();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(page.locator("main section[aria-label] article").first()).toBeVisible(PATIENT);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(seen.asked).toBeGreaterThan(0);
  expect(seen.documents).toBe(2);
});

test("collections that no more can join, the build that answers having no such address, end at the link to the next page", async ({
  page
}) => {
  await page.goto("/collections");
  await hydrated(page);
  await page.route(
    url => url.pathname === "/api/groups",
    route =>
      route.fulfill({
        status: 404,
        headers: { "Server-Timing": 'build;desc="another"' },
        body: "Not Found"
      })
  );
  const groups = await page.locator("main [data-group]").count();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('main a[href="/collections?page=2"]')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(page.locator("main [data-group]")).toHaveCount(groups);
});

test("the built site moves within the page, and its next pages join it", {
  tag: "@served"
}, async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  await page.evaluate(() => {
    (window as { kept?: boolean }).kept = true;
    scrollTo(0, 3500);
  });
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "48");
  await page.locator('main nav a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect(page.locator("main article")).toHaveCount(24);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => "kept" in window)).toBe(true);
});

test("a press whose code does not come says so, and the page stands with its links", async ({
  page
}) => {
  await page.route(/reading\/cards/, route => route.abort());
  await page.goto("/palettes");
  await hydrated(page);
  await card(page, 1)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  await expect(page.locator("main p[role=status]").last()).toHaveText(
    "Something went wrong. Try again."
  );
  await expect(page.locator("main article")).toHaveCount(24);
  const seed = await seedOf(page, 1);
  await card(page, 1)
    .locator('a[aria-label^="Edit "]')
    .evaluate(el => (el as HTMLElement).click());
  await expect(page).toHaveURL(new RegExp(`/${seed}`));
});

test("what a press could not do is said until one can, and no longer", async ({ page }) => {
  let gone = true;
  await page.route(/reading\/cards/, route => (gone ? route.abort() : route.continue()));
  await page.goto("/palettes");
  await hydrated(page);
  await card(page, 1)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  const line = page.locator("main p[role=status]").last();
  await expect(line).toHaveText("Something went wrong. Try again.");
  gone = false;
  const languages = page.locator("footer [data-languages]");
  await languages.getByRole("button").first().click();
  await expect(languages.getByRole("link", { name: /Deutsch/ })).toBeVisible();
  await expect(line).toHaveText("");
});

test("a list the server never answers for is said to have failed as soon as one read would be, though it is asked for twice", async ({
  page
}) => {
  test.setTimeout(60_000);
  await page.goto("/palettes");
  await hydrated(page);
  const asked: [string, number][] = [];
  let pressed = 0;
  await page.route(
    url => url.pathname === "/palettes/rising" || url.pathname === "/api/palettes",
    route => void asked.push([new URL(route.request().url()).pathname, Date.now() - pressed])
  );
  pressed = Date.now();
  await page.locator('main nav a[href="/palettes/rising"]').click();
  await expect(page.getByText("Couldn't load palettes.")).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - pressed).toBeLessThan(18_000);
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  // the second time well before the first would have ended as a failure
  expect(asked.slice(0, 2).map(([path]) => path)).toEqual(["/palettes/rising", "/api/palettes"]);
  expect(asked[1]![1]).toBeLessThan(12_000);
});

test("a page that joins repeats no palette and stands in the page's view, its links with it", async ({
  page
}) => {
  await page.goto("/palettes?style=radialGradient&steps=5");
  await hydrated(page);
  await page.mouse.move(600, 600);
  await page.mouse.wheel(0, 3500);
  await expect(page.locator("[data-count]").first()).toHaveAttribute("data-count", "48");
  const seeds = await page
    .locator("main article [data-own]")
    .evaluateAll(all => all.map(el => (el as HTMLElement).dataset.own!.split(" ")[0]));
  expect(new Set(seeds).size).toBe(seeds.length);
  const last = card(page, 40);
  await expect(last.locator("[data-own]")).toHaveAttribute("style", /radial-gradient/);
  await expect(last.locator('a[aria-label^="Edit "]')).toHaveAttribute(
    "href",
    /style=radialGradient.*steps=5/
  );
});

test("the appearance control repaints the page that stands, then its links and its names, and Back brings the last view", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  const art = card(page, 5).locator("[data-own]");
  const saved = await art.evaluate(el => (el as HTMLElement).style.background);
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page
    .locator("#appearance-menu")
    .getByRole("button", { name: "Angular", exact: true })
    .click();
  await expect(art).toHaveAttribute("style", /conic-gradient/);
  await expect(page).toHaveURL(/style=angularGradient/);
  await expect(card(page, 5).locator('a[aria-label^="Edit "]')).toHaveAttribute(
    "href",
    /style=angularGradient/
  );
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  await page.goto("/palettes/rising");
  await page.goBack();
  await expect(card(page, 5).locator("[data-own]")).toHaveAttribute("style", /conic-gradient/);
  expect(saved).not.toContain("conic-gradient");
});

const pickStyle = async (page: Page, name: string) => {
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.locator("#appearance-menu").getByRole("button", { name, exact: true }).click();
};
/** The styles the page's cards are drawn in, by their pictures and by their links. */
const styles = (page: Page) =>
  page.locator("main article").evaluateAll(all => ({
    pictures: [
      ...new Set(
        all.map(
          el =>
            el.querySelector<HTMLElement>("[data-own]")?.style.background.split("(")[0] ?? "none"
        )
      )
    ],
    links: [
      ...new Set(
        all.map(el =>
          new URL(
            el.querySelector<HTMLAnchorElement>('a[href*="/k"]')?.href ?? location.href
          ).searchParams.get("style")
        )
      )
    ]
  }));

test("a style picked and a list pressed at once leads there in the style, and Back finds every card in it", async ({
  page
}) => {
  await page.goto("/palettes?style=linearSwatches");
  await hydrated(page);
  // a card a pointer has been on is alive as the style is picked
  await card(page, 1).hover();
  await expect(card(page, 1)).toHaveAttribute("data-alive", "");
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.evaluate(() => {
    const tiles = [...document.querySelectorAll<HTMLElement>("#appearance-menu button")];
    tiles.find(el => (el.getAttribute("aria-label") ?? el.textContent) === "Radial")!.click();
    setTimeout(() =>
      document.querySelector<HTMLElement>('main nav a[href^="/palettes/rising"]')!.click()
    );
  });
  await expect(page).toHaveURL(/\/palettes\/rising\?style=radialGradient$/);
  await expect
    .poll(() => styles(page))
    .toEqual({
      pictures: ["radial-gradient"],
      links: ["radialGradient"]
    });
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?style=radialGradient$/);
  await expect
    .poll(() => styles(page))
    .toEqual({
      pictures: ["radial-gradient"],
      links: ["radialGradient"]
    });
});

test("a card that came alive before the view changed stands in the new one as Back returns to it", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await card(page, 1).hover();
  await expect(card(page, 1)).toHaveAttribute("data-alive", "");
  await pickStyle(page, "Angular");
  await expect.poll(async () => (await styles(page)).links).toEqual(["angularGradient"]);
  await page.locator('main nav a[href^="/collections"]').click();
  await expect(page).toHaveURL(/\/collections\?style=angularGradient$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?style=angularGradient$/);
  await expect
    .poll(() => styles(page))
    .toEqual({
      pictures: ["conic-gradient"],
      links: ["angularGradient"]
    });
});

test("the choice a list stands in leads from a page further on back to its first", async ({
  page
}) => {
  await page.goto("/palettes?page=2");
  await hydrated(page);
  await page.getByRole("link", { name: "Popular", exact: true }).click();
  await expect(page).toHaveURL(/\/palettes$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?page=2$/);
});

test("words typed on while a list of collections looks a title up are carried to the page of the search", async ({
  page
}) => {
  await page.goto("/collections");
  await hydrated(page);
  const field = page.getByRole("searchbox");
  let answer = () => {};
  const held = new Promise<void>(done => {
    answer = done;
  });
  await page.route("**/api/collections/suggest*", async route => {
    await held;
    await route.continue();
  });
  // the words are read, and their title is being looked up
  const looked = page.waitForRequest("**/api/collections/suggest*");
  await field.fill("blue");
  await field.press("Enter");
  await looked;
  // the field holds the words searched and what is typed on, which no search has read
  await field.evaluate((input: HTMLInputElement) => {
    input.value = "blue s";
  });
  answer();
  await expect(page).toHaveURL(/\/collections\?q=blue$/);
  await expect(field).toHaveValue("blue s");
});

test("three searches of the collections made one after another, each before the last has landed, end at the third", async ({
  page
}) => {
  await page.goto("/collections");
  await hydrated(page);
  // a connection that takes its time over the titles and the pages alike: the third is asked for before the first has come
  await page.route(
    url => url.pathname.startsWith("/api/collections/suggest") || url.search.startsWith("?q="),
    async route => {
      await new Promise(done => setTimeout(done, 900));
      await route.continue().catch(() => {});
    }
  );
  for (const words of ["blue", "red", "green"]) {
    await page.getByRole("searchbox").fill(words);
    await page.getByRole("searchbox").press("Enter");
    await page.waitForTimeout(250);
  }
  await expect(page).toHaveURL(/\/collections\?q=green$/);
  await expect(page.getByRole("searchbox")).toHaveValue("green");
  await page.waitForTimeout(2000);
  await expect(page).toHaveURL(/\/collections\?q=green$/);
});

test("a search whose code is still on its way lands on no page its reader has opened since", async ({
  page
}) => {
  let bring = () => {};
  const held = new Promise<void>(done => {
    bring = done;
  });
  await page.route(/reading\/typed/, async route => {
    await held;
    await route.continue();
  });
  await page.goto("/palettes?q=blue");
  await hydrated(page);
  await page.getByRole("searchbox").press("Enter");
  await page
    .locator("main article a[aria-label^='Edit ']")
    .first()
    .evaluate(el => (el as HTMLElement).click());
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  const [opened, entries] = await page.evaluate(() => [location.href, history.length]);
  bring();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => [location.href, history.length])).toEqual([opened, entries]);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?q=blue$/);
  await expect(page.locator("main article").first()).toBeVisible();
});

test("a search made again where it stands takes the focus of no page opened after it", async ({
  page
}) => {
  await page.goto("/palettes?q=blue");
  await hydrated(page);
  await page.getByRole("searchbox").press("Enter");
  await page.waitForTimeout(300);
  const link = page.locator("main article a[aria-label^='Edit ']").first();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await page.goBack();
  await expect(page.locator("main article").first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole("searchbox")).not.toBeFocused();
});

test("a search leaves its reader in the field, with what they typed while its page was on its way", async ({
  page
}) => {
  await page.goto("/palettes?style=linearSwatches&steps=5&limit=48");
  await hydrated(page);
  const field = page.getByRole("searchbox");
  let release = () => {};
  const held = new Promise<void>(go => {
    release = go;
  });
  await page.route(
    url => url.searchParams.get("q") === "blue" && url.pathname === "/palettes",
    async route => {
      await held;
      await route.continue();
    }
  );
  const asked = page.waitForRequest(request => request.url().includes("/palettes?q=blue"));
  await field.fill("blue");
  await field.press("Enter");
  await asked;
  await page.keyboard.type(" s");
  release();
  await expect(page).toHaveURL(/\/palettes\?q=blue&style=linearSwatches&steps=5&limit=48$/);
  await expect(page.locator("main h1")).toHaveText(/^Blue /);
  await expect(field).toBeFocused();
  await page.keyboard.type("ea");
  await expect(field).toHaveValue("blue sea");
});

test("a page loaded again leads where the tab was: the home to Rising, a collection to its list's search", async ({
  page
}) => {
  await page.goto("/collections/rising?q=blue");
  await hydrated(page);
  await page.locator("main h2 a").first().click();
  const back = page
    .locator("main")
    .getByRole("link", { name: /Collections/ })
    .first();
  await expect(back).toHaveAttribute("href", "/collections/rising?q=blue");
  await page.reload();
  await hydrated(page);
  await expect(back).toHaveAttribute("href", "/collections/rising?q=blue");
  await page.goto("/palettes/rising");
  await hydrated(page);
  await page.goto("/");
  await hydrated(page);
  await expect(page.locator("main nav").getByRole("link", { name: "Palettes" })).toHaveAttribute(
    "href",
    "/palettes/rising"
  );
});

test("a palette opened from a list leaves the list in its own view, for the whole of the way and on Back", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  // every link and picture that changes from now on
  await page.evaluate(() => {
    const turned: string[] = [];
    Object.assign(window, { turned });
    new MutationObserver(all => {
      for (const { target, attributeName } of all)
        if ((target as Element).closest("main article")) turned.push(attributeName!);
    }).observe(document.querySelector("main")!.parentElement!, {
      subtree: true,
      attributeFilter: ["href", "style"]
    });
  });
  // a palette whose own view is not every other one's
  const edit = page.locator("main article a[aria-label^='Edit '][href*='angle=180']").first();
  await edit.evaluate(el => (el as HTMLElement).focus());
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(card(page, 0)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { turned: string[] }).turned)).toEqual([]);
});

test("a card comes alive under a pointer and answers the first press, once", async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  await expect(page.locator("main [data-alive]")).toHaveCount(0);
  const chosen = await seedOf(page, 2);
  await card(page, 2)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  await expect(
    card(page, 2).getByRole("button", { name: "Remove from selection", includeHidden: true })
  ).toHaveCount(1);
  // the card stands where it stood, alone in its place
  expect(await seedOf(page, 2)).toBe(chosen);
  await expect(page.locator(`main article:has([data-own^="${chosen} "])`)).toHaveCount(1);
});

test("a press begun before a part's code has come lands on what it began on", async ({ page }) => {
  let come = () => {};
  const held = new Promise<void>(resolve => {
    come = resolve;
  });
  await page.route(/reading\/typed/, async route => {
    await held;
    await route.continue();
  });
  await page.goto("/palettes");
  await hydrated(page);
  const tag = page.locator("main [data-colors] a").nth(1);
  const to = await tag.getAttribute("href");
  await tag.hover();
  await page.mouse.down();
  const code = page.waitForResponse(/reading\/typed/);
  come();
  await code;
  await page.waitForTimeout(400);
  // the row still stands as the server drew it under the press
  await expect(page.locator("main [data-tags][data-alive]")).toHaveCount(0);
  await page.mouse.up();
  await expect(page).toHaveURL(new RegExp(`${to!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
});

test("a press on a card is not lost where an account's own page takes the page's place before its code has come", async ({
  page
}) => {
  const gate = () => {
    let open = () => {};
    const held = new Promise<void>(resolve => {
      open = resolve;
    });
    return { held, open };
  };
  const session = gate();
  const code = gate();
  const user = {
    id: "e2e-reader",
    name: "Ada",
    email: "ada@grabient.test",
    emailVerified: true,
    image: null,
    username: "ada",
    createdAt: Date.UTC(2026, 6, 15)
  };
  await page.route("**/api/me/**", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/auth/get-session*", async route => {
    await session.held;
    await route.fulfill({ json: { session: { id: "e2e", userId: user.id }, user } });
  });
  await page.route(/reading\/cards/, async route => {
    await code.held;
    await route.continue();
  });
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  const seed = await seedOf(page, 2);
  await card(page, 2)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  session.open();
  await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
  code.open();
  await expect(
    page
      .locator(`main article:has([data-own^="${seed} "])`)
      .getByRole("button", { name: "Remove from selection", includeHidden: true })
  ).toHaveCount(1);
  await page.waitForTimeout(500);
  await expect(
    page.getByRole("button", { name: "Remove from selection", includeHidden: true })
  ).toHaveCount(1);
});

/** Ada's session and the palettes she likes, answered when the test says so, and what her browser sends the server. */
async function likesOf(page: Page, liked: readonly string[]) {
  const answer = await signsIn(page);
  const sent: { seed: string; liked: boolean }[] = [];
  await page.route("**/api/me/sync", route => {
    const { mutations } = route.request().postDataJSON() as {
      mutations: { id: number; op: { op: string; seed: string; liked: boolean } }[];
    };
    for (const { op } of mutations) if (op.op === "like") sent.push(op);
    return route.fulfill({
      json: {
        cursor: 1,
        reset: true,
        likes: liked.map(seed => ({
          seed,
          style: "linearGradient",
          steps: 7,
          angle: 90,
          at: Date.UTC(2026, 6, 15),
          likes: 50
        })),
        unliked: [],
        collections: [],
        removed: [],
        lastMutation: Math.max(0, ...mutations.map(change => change.id)),
        results: mutations.map(change => ({ id: change.id, ok: true })),
        admin: false
      }
    });
  });
  return { answer, sent };
}

for (const [when, path] of [
  ["before the page knows who reads it", "/palettes"],
  ["as an account's own page takes the page's place", "/ocean-gradients"]
] as const)
  test(`a heart pressed ${when} takes no like away from a palette the account likes`, async ({
    page
  }) => {
    let open = () => {};
    const held = new Promise<void>(resolve => {
      open = resolve;
    });
    await page.route(/reading\/cards/, async route => {
      await held;
      await route.continue();
    });
    const document = await (await page.request.get(path)).text();
    const seed = /data-own="(k[\w-]+)/.exec(document.split("<article")[3]!)![1]!;
    const { answer, sent } = await likesOf(page, [seed]);
    await page.goto(path);
    await hydrated(page);
    await mark(page, "main article");
    const heart = page
      .locator(`main article:has([data-own^="${seed} "])`)
      .getByRole("button", { name: /^Like/ });
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await heart.evaluate(el => (el as HTMLElement).click());
    if (path === "/palettes") open();
    answer();
    await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    open();
    await page.waitForTimeout(800);
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    expect(sent.filter(change => !change.liked)).toEqual([]);
  });

test("a thumb pressed before the page knows who reads it is an account's vote once its own page stands", async ({
  page
}) => {
  const answer = await signsIn(page);
  const votes: { vote: string }[] = [];
  await page.route("**/api/me/collections/ocean-gradients/votes", route => {
    const vote = route.request().postDataJSON();
    votes.push(vote);
    return route.fulfill({ json: vote });
  });
  await page.goto("/ocean-gradients");
  await hydrated(page);
  await card(page, 2).hover();
  await expect(card(page, 2)).toHaveAttribute("data-alive", "");
  const thumb = card(page, 2).getByRole("button", { name: /^Good fit/ });
  await thumb.click();
  answer();
  await expect(page.locator("main [data-alive]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/ocean-gradients$/);
  await expect.poll(() => votes.map(({ vote }) => vote)).toEqual(["up"]);
});

for (const [press, name] of [
  ["a thumb", /^Good fit/],
  ["a heart", /^Like/]
] as const)
  test(`${press} pressed before the page knows that nobody is signed in takes no reader off the page they have opened since`, async ({
    page
  }) => {
    let answer = () => {};
    const answered = new Promise<void>(done => {
      answer = done;
    });
    await page.route("**/api/auth/get-session*", async route => {
      await answered;
      await route.fulfill({ json: null });
    });
    await page.goto("/ocean-gradients");
    await hydrated(page);
    await card(page, 2).hover();
    await expect(card(page, 2)).toHaveAttribute("data-alive", "");
    await card(page, 2).getByRole("button", { name }).click();
    await card(page, 2)
      .locator('a[aria-label^="Edit "]')
      .evaluate(el => (el as HTMLElement).click());
    await expect(page.getByRole("complementary", { name: "Editor" })).toBeVisible();
    const opened = page.url();
    const known = page.waitForResponse("**/api/auth/get-session*");
    answer();
    await known;
    await page.waitForTimeout(500);
    expect(page.url()).toBe(opened);
  });

test("a thumb pressed before the page knows that nobody is signed in leads to sign in", async ({
  page
}) => {
  let answer = () => {};
  const answered = new Promise<void>(done => {
    answer = done;
  });
  await page.route("**/api/auth/get-session*", async route => {
    await answered;
    await route.fulfill({ json: null });
  });
  await page.goto("/ocean-gradients");
  await hydrated(page);
  await card(page, 2).hover();
  await expect(card(page, 2)).toHaveAttribute("data-alive", "");
  await card(page, 2)
    .getByRole("button", { name: /^Good fit/ })
    .click();
  answer();
  await expect(page).toHaveURL(/\/login\?redirect=/);
});

for (const [path, depth] of [
  ["/palettes", 2500],
  ["/collections", 6000],
  ["/", 6000]
] as const)
  test(`the keyboard's place on a card far down ${path} is that card's still as an account's own page takes the page's place, and the row of tags stands where it was`, async ({
    page
  }) => {
    const answer = await signsIn(page);
    await page.goto(path);
    await hydrated(page);
    await page.evaluate(depth => scrollTo(0, depth), depth);
    // the groups a list of collections has there come as it is reached
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            [...document.querySelectorAll("main article")].filter(
              el => el.getBoundingClientRect().top > 200
            ).length
        )
      )
      .toBeGreaterThan(4);
    await page
      .locator('main [data-tags] [role="toolbar"]')
      .evaluate(row => row.scrollTo({ left: 220, behavior: "instant" }));
    /** The card the focus is on: its collection and its palette. */
    const held = () =>
      page.evaluate(() => {
        const at = document.activeElement!;
        const card = at.closest("article");
        return [
          at.getAttribute("aria-label"),
          at.closest<HTMLElement>("[data-group]")?.dataset.group ?? "",
          card?.querySelector<HTMLElement>("[data-own]")?.dataset.own ?? "",
          card?.dataset.alive ?? "of the page's own components"
        ];
      });
    await page.evaluate(() =>
      [...document.querySelectorAll("main article")]
        .filter(el => el.getBoundingClientRect().top > 200)[1]!
        .querySelector<HTMLElement>('button[aria-label="Add to selection"]')!
        .focus({ preventScroll: true })
    );
    await expect.poll(async () => (await held())[3]).toBe("");
    const [name, group, own] = await held();
    answer();
    await expect(page.locator("main [data-alive]")).toHaveCount(0);
    await expect.poll(held).toEqual([name, group, own, "of the page's own components"]);
    expect(
      await page.locator('main [data-tags] [role="toolbar"]').evaluate(row => row.scrollLeft)
    ).toBe(220);
  });

test("a press that opens the browser's menu holds back no card after it, whose release the page never hears", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  const box = (await card(page, 0).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 100);
  await expect(card(page, 0)).toHaveAttribute("data-alive", "");
  await page.mouse.down({ button: "right" });
  // by an event of its own: the pointer's is still down for this browser
  await card(page, 3).evaluate(el =>
    el
      .querySelector("[data-own]")!
      .dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }))
  );
  await expect(card(page, 3)).toHaveAttribute("data-alive", "");
  await page.mouse.up({ button: "right" });
});

test("a page is as tall as it was while a card's component takes the card's place, which Safari's engine lays out once empty", async ({
  page
}) => {
  // in one column, where the page is a card shorter without one, and a reader at its end that much further up
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/ocean-gradients");
  await hydrated(page);
  const last = page.locator("main article").last();
  await last.scrollIntoViewIfNeeded();
  const heights = await last.evaluateHandle(still => {
    const tall = () => document.documentElement.scrollHeight;
    const heights = [tall()];
    // the page with nothing in the card's place, as that engine lays it out as the still card leaves it
    new MutationObserver((changes, watch) => {
      if (!changes.some(change => [...change.removedNodes].includes(still))) return;
      watch.disconnect();
      const card = document.querySelector<HTMLElement>("main [data-alive]")!;
      card.style.display = "none";
      heights.push(tall());
      card.style.display = "";
    }).observe(document.querySelector("main")!, { childList: true, subtree: true });
    return heights;
  });
  await last.hover();
  await expect(last).toHaveAttribute("data-alive", "");
  const [was, empty] = await heights.jsonValue();
  expect(empty).toBe(was);
  // it is as tall as what stands on it from then on
  await expect.poll(() => page.evaluate(() => document.documentElement.style.minHeight)).toBe("");
});

test("a page is as tall as it was while its own components take its place, so a reader deep in it stays there in Safari's engine", async ({
  page
}) => {
  // no more of it comes meanwhile
  await page.goto("/ocean-gradients");
  await hydrated(page);
  await page.evaluate(() => scrollTo(0, 2500));
  const heights = await page.locator("main").evaluateHandle(still => {
    const tall = () => document.documentElement.scrollHeight;
    const heights = [tall()];
    new MutationObserver((_, watch) => {
      const main = document.querySelector("main");
      if (still.isConnected || !main) return;
      watch.disconnect();
      const drawn = main.parentElement!;
      drawn.style.display = "none";
      heights.push(tall());
      drawn.style.display = "";
    }).observe(document.body, { childList: true, subtree: true });
    return heights;
  });
  await pickEffect(page, "Silk");
  await expect.poll(() => heights.jsonValue()).toHaveLength(2);
  const [was, empty] = await heights.jsonValue();
  expect(empty).toBe(was);
  await expect.poll(() => page.evaluate(() => document.documentElement.style.minHeight)).toBe("");
});

test("a card reached on the line under its picture comes alive with no word that the pointer is on the picture", async ({
  page
}) => {
  // a picture that plays does so from that word until the pointer leaves it, which it never does here
  await page.addInitScript(() => {
    const told: string[] = [];
    Object.assign(window, { told });
    document.addEventListener(
      "pointerover",
      e => {
        const card = (e.target as Element).closest("article");
        if (!e.isTrusted && card)
          told.push(card.querySelector<HTMLElement>("[data-own]")!.dataset.own!.split(" ")[0]!);
      },
      true
    );
  });
  await page.goto("/palettes?style=silk");
  await hydrated(page);
  const told = () => page.evaluate(() => (window as unknown as { told: string[] }).told);
  await card(page, 1).locator("[data-age]").hover();
  await expect(card(page, 1)).toHaveAttribute("data-alive", "");
  await page.waitForTimeout(300);
  expect(await told()).toEqual([]);
  const seed = await seedOf(page, 2);
  await card(page, 2).locator("[data-own]").hover();
  await expect(card(page, 2)).toHaveAttribute("data-alive", "");
  await expect.poll(told).toEqual([seed]);
});

test("the keyboard's focus stays on the link it reached as its card comes alive", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  const link = card(page, 3).locator('a[aria-label^="Edit "]');
  const name = await link.getAttribute("aria-label");
  await link.focus();
  await expect(page.locator("main article[data-alive]")).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(name);
});

for (const [path, press, said] of [
  ["/palettes", "Rising", "Updating…"],
  ["/collections", "Rising", "Updating…"],
  ["/", "Palettes", "Updating…"],
  ["/?q=teal", "Collections", "Searching…"]
] as const)
  test(`${path} says so while the list pressed from it is on its way`, async ({ page }) => {
    let answer = () => {};
    const held = new Promise<void>(resolve => {
      answer = resolve;
    });
    await page.goto(path);
    await hydrated(page);
    await page.route(
      url => /^\/(palettes|collections)/.test(url.pathname),
      async route => {
        await held;
        await route.continue();
      }
    );
    const busy = page.locator("main[aria-busy], main [aria-busy]");
    const lists = await busy.count();
    await expect(lineOf(page)).toHaveText("");
    await pressList(page, press);
    await expect(lineOf(page)).toHaveText(said);
    if (lists) await expect(busy.first()).toHaveAttribute("aria-busy", "true");
    answer();
    await expect(page).toHaveURL(url => url.pathname !== new URL(path, url).pathname);
    await expect(lineOf(page)).toHaveText("");
    // the page left as it said so says nothing as it is returned to
    await page.goBack();
    await expect(page).toHaveURL(url => url.pathname + url.search === path);
    await expect(lineOf(page)).toHaveText("");
    if (lists) await expect(busy.first()).toHaveAttribute("aria-busy", "false");
  });

test("the picture press in the field says what it does, to a pointer and to the keyboard", async ({
  page
}) => {
  for (const path of ["/", "/palettes", "/collections"]) {
    await page.goto(path);
    await hydrated(page);
    const press = page.locator("main search").getByRole("button", { name: "Search by image" });
    await press.hover();
    await expect(page.getByRole("tooltip")).toHaveText("Search by image");
    await page.mouse.move(5, 500);
    await expect(page.getByRole("tooltip")).toBeHidden();
    await page.getByRole("searchbox").focus();
    await page.keyboard.press("Tab");
    await expect(press).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText("Search by image");
  }
});

test("Popular leads to Rising in the frame this tab read it in last, and says which", async ({
  page
}) => {
  /* the frames past the week's are off in the tests' data: their list is asked for as the week's, and the row is written
     as it is with them on (ui/ListNav.tsx) */
  await page.route(
    url => url.pathname === "/palettes",
    async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace(
        /(<a [^>]*href="\/palettes\/rising[^"]*"[^>]*)>Rising<\/a>/,
        '$1 aria-label="Rising 1w, Rising, 1 week"><span><span aria-hidden="true"><span><span data-form="1w"></span><span data-form="3m"></span></span></span><span><span><span>Rising</span> <span data-detail="">1w</span></span></span></span></a>'
      );
      return route.fulfill({ response, body });
    }
  );
  await page.goto("/palettes");
  await hydrated(page);
  const rising = page.locator("main nav a[href*='/rising']");
  await expect(rising).toHaveAttribute("href", "/palettes/rising");
  await page.evaluate(() =>
    sessionStorage.setItem("grabient-order", JSON.stringify({ order: "rising", frame: "3m" }))
  );
  await page.goto("/palettes?style=radialGradient");
  await hydrated(page);
  await expect(rising).toHaveAttribute("href", "/palettes/rising/3m?style=radialGradient");
  await expect(rising).toHaveAccessibleName("Rising 3m, Rising, 3 months");
  await expect(rising.locator("[data-detail]")).toHaveText("3m");
  // a frame no longer offered is the week's
  await page.evaluate(() =>
    sessionStorage.setItem("grabient-order", JSON.stringify({ order: "rising", frame: "1y" }))
  );
  await page.reload();
  await hydrated(page);
  await page.waitForTimeout(300);
  await expect(rising).toHaveAttribute("href", "/palettes/rising?style=radialGradient");
});

test("the footer's languages open at their first press", async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  const languages = page.locator("footer [data-languages]");
  await languages.getByRole("button").first().click();
  await expect(languages.getByRole("link", { name: /Deutsch/ })).toBeVisible();
});

test("the groups that join a page are drawn as its document draws its own", async ({ request }) => {
  /* the same components in the same words: the two that both draw are one markup */
  const groups = (markup: string) =>
    [...markup.matchAll(/<div data-group="([^"]+)"/g)].map(([, slug], at, all) => ({
      slug,
      markup: markup
        .slice(all[at]!.index, all[at + 1]?.index)
        .replace(/ (?:data-hk|_hk)="?[^\s">]*"?/g, "")
        .replace(/<!--.*?-->/g, "")
    }));
  for (const [path, asked, at] of [
    ["/", "page=1&from=0", 0],
    // the list's first group leads with the ad
    ["/collections", "page=1&from=0&sort=popular", 1],
    ["/collections/rising?steps=5", "page=1&from=0&sort=rising&steps=5", 1],
    ["/collections?style=silk", "page=1&from=0&sort=popular&style=silk", 1],
    ["/?style=glass&angle=30", "page=1&from=0&style=glass&angle=30", 0],
    ["/collections?soft=40&grain=30", "page=1&from=0&sort=popular&soft=40&grain=30", 1]
  ] as const) {
    const drawn = groups(await (await request.get(path)).text());
    const joined = groups(await (await request.get(`/api/groups?${asked}`)).text());
    expect(joined.length).toBeGreaterThan(2);
    expect(joined[at]!.slug).toBe(drawn[at]!.slug);
    expect(joined[at]!.markup).toBe(drawn[at]!.markup);
  }
});

test("a list of collections goes on in groups to its next page, and opens the one whose title is typed", async ({
  page
}) => {
  const asked = reads(page);
  await page.goto("/collections");
  await hydrated(page);
  await expect(page.locator("main [data-group]")).toHaveCount(3);
  const named = page.locator("main [data-group] h2 a");
  const title = (await named.nth(1).textContent())!.trim();
  const slug = (await named.nth(1).getAttribute("href"))!;
  for (let deep = 9; deep <= 21; deep += 6) {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.locator("main [data-group]").count()).toBeGreaterThanOrEqual(deep);
  }
  const slugs = await page
    .locator("main [data-group]")
    .evaluateAll(all => all.map(el => (el as HTMLElement).dataset.group));
  expect(new Set(slugs).size).toBe(slugs.length);
  expect(asked.api.filter(path => !/^\/api\/(groups\?|palette-)/.test(path))).toEqual([]);
  await page.getByRole("searchbox").fill(title);
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(url => url.pathname === slug);
  await expect(page.locator("main h1")).toHaveText(title);
  // the way back leads to the list it was opened from
  await expect(page.locator("main [data-back] a")).toHaveAttribute("href", "/collections");
});

test("a list of collections answers what is typed with their titles, in its order", async ({
  page
}) => {
  await page.goto("/collections/rising");
  await hydrated(page);
  await page.getByRole("searchbox").fill("blue");
  const tags = page.locator("main [data-tags][data-alive] a");
  await expect(tags.first()).toHaveAttribute("href", /\/rising$/);
  await expect(page.locator("main [data-lead-word]")).toHaveCount(0);
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/\/collections\/rising\?q=blue$/);
});

test("a press made before the app starts is answered once it has, and once", async ({ page }) => {
  let start = () => {};
  const held = new Promise<void>(resolve => {
    start = resolve;
  });
  // the app's own entry: every other script waits on it
  await page.route(
    /\/(?:src\/client\.tsx|@id\/virtual:tanstack-start-client-entry|assets\/index-)/,
    async route => {
      await held;
      await route.continue();
    }
  );
  await page.goto("/palettes", { waitUntil: "commit" });
  const seed = await seedOf(page, 2);
  await card(page, 2)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  start();
  await hydrated(page);
  await expect(
    page
      .locator(`main article:has([data-own^="${seed} "])`)
      .getByRole("button", { name: "Remove from selection", includeHidden: true })
  ).toHaveCount(1);
  await page.waitForTimeout(500);
  await expect(
    page.getByRole("button", { name: "Remove from selection", includeHidden: true })
  ).toHaveCount(1);
});

test("Saved pressed before the page knows who reads it leads to sign in as soon as it does, and the page stands", async ({
  page
}) => {
  let answer = () => {};
  const held = new Promise<void>(resolve => {
    answer = resolve;
  });
  await page.route("**/api/auth/get-session*", async route => {
    await held;
    await route.fulfill({ json: null });
  });
  await page.goto("/collections");
  await hydrated(page);
  await mark(page, "main article");
  await page.locator("main nav").getByRole("button", { name: "Saved" }).click();
  await page.waitForTimeout(800);
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  answer();
  await expect(page).toHaveURL(/\/login\?redirect=%2Fcollections%2Fsaved$/);
});

test("a list or a collection a pointer reaches is read before the press", async ({ page }) => {
  await page.goto("/collections");
  await hydrated(page);
  const asked = reads(page);
  const title = page.locator("main [data-group] h2 a").first();
  const to = await title.getAttribute("href");
  await title.hover();
  await expect.poll(() => asked.pages).toEqual([to]);
  await page.locator('main nav a[href="/collections/rising"]').hover();
  await expect.poll(() => asked.pages).toEqual([to, "/collections/rising"]);
  await page.locator('main nav a[href="/collections/rising"]').click();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  // the press asks for nothing more
  expect(asked.pages).toEqual([to, "/collections/rising"]);
});

test("the ad's eye looks at the pointer on the page the server drew", async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  const ad = page.locator("main [data-ad]").first();
  // the eye comes with the moving scene, once the page is at rest
  await expect(ad.locator("svg")).toHaveCount(1);
  await expect(ad.locator("svg[data-follows]")).toHaveCount(0);
  await ad.hover();
  await expect(ad.locator("svg[data-follows]")).toHaveCount(1);
  await page.mouse.move(0, 0);
  await expect(ad.locator("svg[data-follows]")).toHaveCount(0);
});

test("the ad's scene plays on the page the server drew, ends as the page is left, and plays again on Back", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  const ad = page.locator("main [data-ad]").first();
  const motions = () => ad.evaluate(el => el.getAnimations({ subtree: true }).length);
  await expect.poll(motions).toBeGreaterThan(10);
  const played = await ad.evaluateHandle(el => el.getAnimations({ subtree: true }));
  await page.locator('main nav a[href="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect
    .poll(() => played.evaluate(all => all.every(motion => motion.playState === "idle")))
    .toBe(true);
  await expect.poll(motions).toBeGreaterThan(10);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect.poll(motions).toBeGreaterThan(10);
  await expect(ad.locator("[data-shown]")).toHaveCount(1);
});

for (const path of ["/", "/collections"])
  test(`${path} is as tall as its first page from the start, and a reload finds the depth it was left at`, async ({
    page
  }) => {
    await page.goto(path);
    await hydrated(page);
    const tall = () => page.evaluate(() => document.documentElement.scrollHeight);
    await expect(page.locator("main [data-room]")).toHaveCount(1);
    const at = await tall();
    await page.evaluate(() => scrollTo(0, 9000));
    await expect
      .poll(() => page.locator("main [data-group]").count(), { timeout: 15_000 })
      .toBeGreaterThan(8);
    expect(Math.abs((await tall()) - at)).toBeLessThan(at / 20);
    await page.waitForTimeout(500);
    await page.reload();
    await hydrated(page);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => scrollY)).toBe(9000);
    const shown = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main [data-group]")].some(
          el => el.getBoundingClientRect().bottom > innerHeight / 2
        )
      );
    await expect.poll(shown).toBe(true);
  });

for (const [path, status, words] of [
  ["/palettes", 500, "Something went wrong. Try again."],
  ["/palettes", 429, "Too many requests. Try again later."],
  ["/de/palettes", 500, "Etwas ist schiefgelaufen. Versuche es erneut."],
  ["/collections", 500, "Something went wrong. Try again."],
  ["/collections?q=blue", 429, "Too many requests. Try again later."]
] as const)
  test(`${path} says why no more of it came after a ${status}, in the page's language, and Retry brings it`, async ({
    page
  }) => {
    const more = (url: URL) =>
      url.pathname === "/api/groups" ||
      (/palettes$/.test(url.pathname) && !!url.searchParams.get("page"));
    await page.route(more, route => route.fulfill({ status, body: "" }));
    await page.goto(path);
    await hydrated(page);
    const cards = await page.locator("main article").count();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(lineOf(page)).toHaveText(words);
    await expect(lineOf(page)).toHaveRole("alert");
    // the way to ask again stands in the place of the way on
    const retry = page.locator("main [data-mark] + * button");
    await expect(retry).toBeVisible();
    await expect(page.locator("main [data-mark] + * a:visible")).toHaveCount(0);
    await page.unroute(more);
    await retry.click();
    await expect.poll(() => page.locator("main article").count()).toBeGreaterThan(cards);
    await expect(retry).toHaveCount(0);
    await expect(lineOf(page)).toHaveText("");
    await expect(lineOf(page)).toHaveRole("status");
  });

test("the selection's screen opens over the page the server drew, which stands beneath it and reads nothing", async ({
  page
}) => {
  const asked = reads(page);
  await page.goto("/palettes?style=radialGradient");
  await hydrated(page);
  await mark(page, "main article");
  const chosen = await seedOf(page, 2);
  await card(page, 2)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  await page.locator('main [data-selected="end"] button').click();
  await expect(page).toHaveURL(/[?&]selection$/);
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Selection", level: 1 })).toBeAttached();
  await expect(page.locator("main").first()).toBeHidden();
  await expect(page.locator("footer")).toHaveCount(0);
  // kept in an account's collections, once somebody is signed in
  await page.getByRole("radio", { name: "Save" }).click();
  await expect(
    page.getByRole("group", { name: "Save to" }).getByRole("link", { name: "Sign in" })
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/palettes\?style=radialGradient$/);
  await expect(page.locator("main").first()).toBeVisible();
  await expect(page.locator("footer")).toBeVisible();
  const stood = await standing(page, "main article");
  expect(stood.filter(Boolean)).toHaveLength(23);
  expect(await seedOf(page, 2)).toBe(chosen);
  // Forward opens it again, over the page as it is
  await page.goForward();
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  expect(asked.pages).toEqual([]);
  expect(asked.api.filter(path => LIST_DATA.test(path.split("?")[0]!))).toEqual([]);
});

test("a page reloaded on its selection opens on the screen, and Close leads to the list beneath", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await card(page, 1)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  await page.locator('main [data-selected="end"] button').click();
  await expect(page.getByRole("button", { name: "Close selection" })).toBeVisible();
  await page.reload();
  await hydrated(page);
  await page.getByRole("button", { name: "Close selection" }).click();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(card(page, 0)).toBeVisible();
  await expect(page.locator('main [data-selected="end"] button')).toBeVisible();
});

test("the selection opened deep in a list closes on the same depth", async ({ page }) => {
  await page.goto("/palettes");
  await hydrated(page);
  await page.mouse.move(600, 600);
  const feed = page.locator("[data-count]").first();
  await expect
    .poll(
      async () => {
        await page.mouse.wheel(0, 900);
        return Number(await feed.getAttribute("data-count"));
      },
      { timeout: 15_000 }
    )
    .toBeGreaterThanOrEqual(72);
  await page.waitForTimeout(800);
  const depth = await page.evaluate(() => scrollY);
  await page.evaluate(() => {
    const near = [...document.querySelectorAll("main article")].find(
      el => el.getBoundingClientRect().top > 100
    )!;
    near.querySelector<HTMLElement>('button[aria-label="Add to selection"]')!.click();
  });
  await page
    .locator('main [data-selected="end"] button')
    .evaluate(el => (el as HTMLElement).click());
  await expect(page).toHaveURL(/[?&]selection/);
  await page.goBack();
  await expect(page).not.toHaveURL(/selection/);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(depth);
  expect(Number(await feed.getAttribute("data-count"))).toBeGreaterThanOrEqual(72);
});

/** Ada's session, which answers when the test says so. */
async function signsIn(page: Page): Promise<() => void> {
  let answer = () => {};
  const held = new Promise<void>(resolve => {
    answer = resolve;
  });
  const user = {
    id: "e2e-reader",
    name: "Ada",
    email: "ada@grabient.test",
    emailVerified: true,
    image: null,
    username: "ada",
    createdAt: Date.UTC(2026, 6, 15)
  };
  await page.route("**/api/me/**", route => route.fulfill({ status: 401, json: {} }));
  await page.route("**/api/auth/get-session*", async route => {
    await held;
    await route.fulfill({ json: { session: { id: "e2e", userId: user.id }, user } });
  });
  return answer;
}

test("an account's own page takes the words a reader is typing with it, once they leave the field", async ({
  page
}) => {
  const answer = await signsIn(page);
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  const stands = async () => (await standing(page, "main article")).some(Boolean);
  const field = page.getByRole("searchbox");
  await field.click();
  await page.keyboard.type("blue");
  answer();
  await page.waitForTimeout(1500);
  await page.keyboard.type(" sea");
  expect(await stands()).toBe(true);
  await expect(field).toHaveValue("blue sea");
  await expect(field).toBeFocused();
  await page.locator("header").getByRole("button").first().focus();
  await expect.poll(stands).toBe(false);
  await expect(field).toHaveValue("blue sea");
});

test("an account's look at a collection is counted once", async ({ page }) => {
  const answer = await signsIn(page);
  const seen: string[] = [];
  await page.route("**/api/used", route => {
    seen.push(route.request().postDataJSON().action);
    return route.fulfill({ status: 204, body: "" });
  });
  await page.goto("/collections");
  await hydrated(page);
  const to = await page.locator("main [data-group] h2 a").first().getAttribute("href");
  await page.goto(to!);
  await hydrated(page);
  await mark(page, "main article");
  answer();
  await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => seen).toEqual(["view"]);
  await page.waitForTimeout(500);
  expect(seen).toEqual(["view"]);
});

test("a like an account gave after a collection was kept stands over the count the kept copy has", async ({
  page
}) => {
  const answer = await signsIn(page);
  await page.goto("/collections");
  await hydrated(page);
  const to = await page.locator("main [data-group] h2 a").first().getAttribute("href");
  await page.goto(to!);
  await hydrated(page);
  const seed = await seedOf(page, 1);
  // liked a minute ago, on this page's copy of three minutes ago: one of five has its counts asked again
  await page.evaluate(
    ([seed, at]) =>
      localStorage.setItem("grabient-like-counts", JSON.stringify({ [seed]: { count: 777, at } })),
    [seed, Date.now() - 60_000] as const
  );
  await page.route("**/api/collections/*", async route => {
    const response = await route.fetch();
    const headers = { ...response.headers(), age: "180", date: new Date().toUTCString() };
    return route.fulfill({ response, headers });
  });
  await page.reload();
  await hydrated(page);
  await mark(page, "main article");
  answer();
  await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
  const heart = page
    .locator("main article")
    .filter({ has: page.locator(`[data-own^="${seed} "]`) })
    .getByRole("button", { name: /^Like/ });
  await expect(heart).toHaveAccessibleName("Like, 777");
});

test("the row of tags the server drew says it goes on, and its arrow takes it there", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  const row = page.locator("main [data-tags]");
  await expect(page.locator("main [data-alive]")).toHaveCount(0);
  await expect(row.locator('[data-side="after"][data-on]')).toHaveCount(1);
  await expect(row.locator('[data-side="before"][data-on]')).toHaveCount(0);
  await row.getByRole("button", { name: "More tags" }).click();
  await expect
    .poll(() => row.getByRole("toolbar").evaluate(el => el.scrollLeft))
    .toBeGreaterThan(50);
  await expect(row.locator('[data-side="before"][data-on]')).toHaveCount(1);
  // the page around it stands
  await expect(page).toHaveURL(/\/palettes$/);
});

test("a collection's own presses and its files are answered in their place, and the page stands", async ({
  page,
  context
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/collections");
  await hydrated(page);
  const to = await page.locator("main [data-group] h2 a").first().getAttribute("href");
  await page.goto(to!);
  await hydrated(page);
  await mark(page, "main article");
  const files = page.getByRole("region", { name: "Export" });
  await files.getByRole("button", { name: "Copy URL" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(new RegExp(`${to}$`));
  await files.getByRole("button", { name: "Copying. Switch to download" }).click();
  await expect(files.getByRole("button", { name: "Download CSS" })).toBeVisible();
  // by the page's own scroll: a card under a pointer comes alive, and another stands in its place
  await page.getByRole("button", { name: "Add all to selection" }).press("Enter");
  const none = page.getByRole("button", { name: "Remove all from selection" });
  await expect(none).toBeFocused();
  await expect(page.locator('main [data-selected="end"] button')).toBeVisible();
  await none.press("Enter");
  await expect(page.getByRole("button", { name: "Add all to selection" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/login");
  await page.goBack();
  await expect(page).toHaveURL(url => url.pathname === to);
  await expect(page.locator("main h1")).toBeVisible();
  expect(await page.locator("main").count()).toBe(1);
});

/* What the lists play beside plain gradients. */

const HOLDERS = "[data-glass-still], [data-blob-still], [data-fx-still]";
/** Follows what the cards in the window show from now on, frame by frame: an effect by its kind, a gradient by its
    family, "empty" for a card with neither. */
const film = (page: Page) =>
  page.evaluate(holders => {
    const frames: string[][] = [];
    Object.assign(window, { frames });
    const shows = (card: Element) => {
      const picture = card.querySelector<HTMLElement>("[data-own]")!;
      const still = picture.querySelector<HTMLElement>(holders);
      if (still && picture.dataset.peek === undefined)
        return getComputedStyle(still).backgroundImage !== "none" ||
          still.querySelector("canvas[data-painted]")
          ? still.closest<HTMLElement>("[data-kind]")!.dataset.kind!
          : "empty";
      const { backgroundImage } = getComputedStyle(picture);
      return backgroundImage === "none" ? "empty" : backgroundImage.split("-gradient")[0]!;
    };
    const look = () => {
      const seen = [...document.querySelectorAll("main article")]
        .filter(card => {
          const { width, top, bottom } = card.getBoundingClientRect();
          return width > 0 && bottom > 0 && top < innerHeight;
        })
        .map(shows);
      if (JSON.stringify(seen) !== JSON.stringify(frames.at(-1))) frames.push(seen);
      requestAnimationFrame(look);
    };
    look();
  }, HOLDERS);
const only = (frames: string[][]) => [...new Set(frames.flat())].sort();
/** What the cards in the window show in the last frame, each kind once. */
const now = (page: Page) =>
  page.evaluate(() => (window as unknown as { frames: string[][] }).frames.slice(-1)).then(only);
/** What they showed in any frame since this was last asked, the last one left to go on from. */
const cut = (page: Page) =>
  page
    .evaluate(() => {
      const { frames } = window as unknown as { frames: string[][] };
      return frames.splice(0, frames.length, frames.at(-1)!);
    })
    .then(only);

for (const kind of ["glass", "silk", "blob"])
  test(`a list playing ${kind} shows it on every card in the window, to its end and through a page that joins, by no card's component`, async ({
    page
  }) => {
    await page.goto(`/palettes?style=${kind}`);
    await hydrated(page);
    const feed = page.locator("[data-count]").first();
    await film(page);
    const settled = () => expect.poll(() => now(page)).toEqual([kind]);
    await settled();
    for (let screens = 0; screens < 14; screens++) {
      await page.evaluate(() => scrollBy(0, innerHeight * 0.9));
      await settled();
    }
    expect(Number(await feed.getAttribute("data-count"))).toBeGreaterThanOrEqual(48);
    await expect(page.locator("main [data-alive]")).toHaveCount(0);
  });

test("where the GPU draws no glass, each card near the window has its still as an SVG, those past it too", async ({
  page
}) => {
  await page.goto("/palettes?style=glass");
  await hydrated(page);
  const left = () =>
    page.locator("main article [data-glass-still]").evaluateAll(
      all =>
        all.filter(el => {
          const { width, top, bottom } = el.getBoundingClientRect();
          return (
            width &&
            bottom > -innerHeight &&
            top < 2 * innerHeight &&
            !getComputedStyle(el).backgroundImage.startsWith('url("data:image/svg+xml')
          );
        }).length
    );
  await expect.poll(left).toBe(0);
  await page.evaluate(() => scrollBy(0, innerHeight));
  await expect.poll(left).toBe(0);
});

test("a list of gradients, and a collection, ask for no code of an effect, a soft or the strips' drawing", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (
      /(?:Effect|Glass|Blob|Fx)(?:Art|Swatch|s)\.|(?:glass|blob|fx)-(?:draw|still)|engine\/src\/(?:glass|blob|soft)\.|reading\/st(?:ills|rips)\.|strips-draw/.test(
        pathname
      )
    )
      asked.push(pathname);
  });
  for (const path of ["/palettes", "/collections", "/ocean-gradients"]) {
    await page.goto(path);
    await hydrated(page);
    await page.evaluate(() => scrollTo(0, 1500));
    await page.waitForTimeout(1200);
    expect(asked, path).toEqual([]);
  }
});

test("a move between lists playing an effect has it on every card from the first frame, there and on Back", async ({
  page
}) => {
  await page.goto("/palettes?style=silk");
  await hydrated(page);
  await film(page);
  await page.locator('main nav a[href^="/palettes/rising"]').click();
  await expect(page).toHaveURL(/\/palettes\/rising\?style=silk$/);
  await expect(page.getByRole("heading", { name: "Rising", level: 2 })).toBeVisible();
  await page.waitForTimeout(300);
  expect(await cut(page)).toEqual(["silk"]);
  await page.locator('main nav a[href^="/collections"]').first().click();
  await expect(page).toHaveURL(/\/collections(\/rising)?\?style=silk$/);
  await expect(page.locator("main [data-group]").first()).toBeVisible();
  await page.waitForTimeout(300);
  expect(await cut(page)).toEqual(["silk"]);
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Popular", level: 2 })).toBeVisible();
  await page.waitForTimeout(300);
  expect(await cut(page)).toEqual(["silk"]);
});

const pickEffect = async (page: Page, name: string) => {
  await pickStyle(page, name);
  await page.keyboard.press("Escape");
};

test("a list read in one look and pressed again once another was chosen shows that one from its first frame", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await pressList(page, "Collections");
  await expect(page).toHaveURL(/\/collections$/);
  await pickEffect(page, "Silk");
  await expect(page).toHaveURL(/\/collections\?style=silk$/);
  await film(page);
  await expect.poll(() => now(page)).toEqual(["silk"]);
  await cut(page);
  const named = (name: string) => page.getByRole("heading", { name, level: 2 });
  await pressList(page, "Palettes");
  await expect(page).toHaveURL(/\/palettes\?style=silk$/);
  await expect(named("Popular")).toBeVisible();
  await page.waitForTimeout(400);
  expect(await cut(page)).toEqual(["silk"]);
  // let go of on another list, the first is in gradients from the first frame
  await pressList(page, "Rising");
  await expect(named("Rising")).toBeVisible();
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect(page).toHaveURL(/\/palettes\/rising$/);
  await expect.poll(() => now(page)).not.toContain("silk");
  await cut(page);
  await pressList(page, "Popular");
  await expect(named("Popular")).toBeVisible();
  await page.waitForTimeout(400);
  expect(await cut(page)).not.toContain("silk");
});

/** The lists' own data, which only a page of components reads. */
const LIST_DATA = /^\/api\/(?:palettes|hot|search\.json|collections(?:\/(?!suggest)[^/]+)?)$/;

test("a list that comes while the one before it is still being drawn anew plays the effect chosen meanwhile", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  let come = () => {};
  const held = new Promise<void>(resolve => {
    come = resolve;
  });
  await page.route(
    url => url.pathname === "/palettes/rising",
    async route => {
      await held;
      await route.continue();
    }
  );
  // what the list being left reads for itself never comes
  await page.route(
    url => LIST_DATA.test(url.pathname) && url.searchParams.get("sort") !== "rising",
    () => {}
  );
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await expect(page.getByRole("button", { name: "Silk", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await pressList(page, "Rising");
  await pickEffect(page, "Silk");
  await page.waitForTimeout(300);
  come();
  await expect(page.getByRole("heading", { name: "Rising", level: 2 })).toBeVisible();
  await film(page);
  await expect.poll(() => now(page)).toEqual(["silk"]);
});

test("a page whose account becomes known once a link was pressed stands as it is until the next one comes", async ({
  page
}) => {
  const answer = await signsIn(page);
  let come = () => {};
  const coming = new Promise<void>(done => {
    come = done;
  });
  await page.route(
    url => /^\/(api\/collections\/)?ocean-gradients$/.test(url.pathname),
    async route => {
      await coming;
      await route.continue();
    }
  );
  await page.goto("/collections");
  await hydrated(page);
  const groups = page.locator("main [data-group]");
  const shown = await groups.count();
  await page.locator('main h2 a[href="/ocean-gradients"]').click();
  await expect(page).toHaveURL(/\/ocean-gradients$/);
  // the list's own components have all they read before the collection's page does
  const read = page.waitForResponse(answer => answer.url().includes("/api/collections?"));
  answer();
  await read;
  await page.waitForTimeout(600);
  await expect(groups).toHaveCount(shown);
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  come();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ocean gradients");
});

test("an account's lists of collections each show their own as the reader goes back and forth between them", async ({
  page
}) => {
  const answer = await signsIn(page);
  await page.goto("/collections");
  await hydrated(page);
  await mark(page, "main");
  answer();
  // its own components stand in the page's place
  await expect.poll(async () => (await standing(page, "main")).some(Boolean)).toBe(false);
  const shown = () =>
    page
      .locator("main [data-group]")
      .evaluateAll(groups => groups.slice(0, 3).map(at => (at as HTMLElement).dataset.group));
  const popular = await shown();
  await pressList(page, "Rising");
  await expect.poll(shown).not.toEqual(popular);
  const rising = await shown();
  await page.goBack();
  await expect(page).toHaveURL(/\/collections$/);
  await expect.poll(shown).toEqual(popular);
  await page.goForward();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  await expect.poll(shown).toEqual(rising);
});

test("a list that comes as the account is known is the account's own, while the one before it is still being drawn anew", async ({
  page
}) => {
  const answer = await signsIn(page);
  await page.goto("/palettes");
  await hydrated(page);
  let come = () => {};
  const held = new Promise<void>(resolve => {
    come = resolve;
  });
  const asked = page.waitForRequest(request => request.url().endsWith("/palettes/rising"));
  await page.route(
    url => url.pathname === "/palettes/rising",
    async route => {
      await held;
      await route.continue();
    }
  );
  const own = page.waitForRequest(request => LIST_DATA.test(new URL(request.url()).pathname));
  await page.route(
    url => LIST_DATA.test(url.pathname) && url.searchParams.get("sort") !== "rising",
    () => {}
  );
  await pressList(page, "Rising");
  await asked;
  answer();
  await own;
  await page.evaluate(() =>
    new MutationObserver((_, watch) => {
      const cards = document.querySelectorAll("main article");
      if (!/rising/i.test(document.title) || cards.length < 24) return;
      for (const el of cards) (el as HTMLElement & { stood?: boolean }).stood = true;
      watch.disconnect();
    }).observe(document, { childList: true, subtree: true })
  );
  come();
  await expect(page.getByRole("heading", { name: "Rising", level: 2 })).toBeVisible();
  // the server's cards give way to the page's own, which it draws from its own read
  await expect
    .poll(async () => {
      const stood = await standing(page, "main article");
      return stood.length > 4 && !stood.some(Boolean);
    })
    .toBe(true);
});

/** The lists' data refused from now on, until the way back it returns. */
async function refused(page: Page, status = 500): Promise<() => Promise<void>> {
  const at = (url: URL) => LIST_DATA.test(url.pathname);
  await page.route(at, route =>
    route.fulfill({ status, json: { error: "Something went wrong. Try again." } })
  );
  return () => page.unroute(at);
}

for (const path of ["/palettes", "/collections", "/", "/ocean-gradients"])
  test(`an effect chosen on ${path} while its data cannot be read is drawn on the cards that stand`, async ({
    page
  }) => {
    await refused(page);
    await page.goto(path);
    await hydrated(page);
    const cards = await page.locator("main article").count();
    await film(page);
    const plain = await cut(page);
    await pickEffect(page, "Silk");
    await expect(page).toHaveURL(/\?style=silk$/);
    await expect.poll(() => now(page)).toEqual(["silk"]);
    await expect(page.locator("main article")).toHaveCount(cards);
    await expect(lineOf(page)).toHaveText("");
    // the cards down the page too, their links with them
    await expect
      .poll(() =>
        page.locator('main article a[aria-label^="Edit "]:not([href*="style=silk"])').count()
      )
      .toBe(0);
    await page.getByRole("button", { name: "Reset appearance" }).click();
    await expect.poll(() => now(page)).toEqual(plain);
    expect(await cut(page)).not.toContain("empty");
  });

test("an account whose page cannot be read keeps the list with its hearts, and has its own page at the next press once it can", async ({
  page
}) => {
  const document = await (await page.request.get("/palettes")).text();
  const seed = /data-own="(k[\w-]+)/.exec(document.split("<article")[3]!)![1]!;
  const { answer } = await likesOf(page, [seed]);
  const again = await refused(page);
  await page.goto("/palettes");
  await hydrated(page);
  answer();
  const heart = page
    .locator(`main article:has([data-own^="${seed} "])`)
    .getByRole("button", { name: /^Like/ });
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main article")).toHaveCount(24);
  await expect(page.locator("main article[data-alive]")).toHaveCount(24);
  await expect(lineOf(page)).toHaveText("");
  await again();
  await page.locator("main h2").first().click();
  await expect(page.locator("main article[data-alive]")).toHaveCount(0);
  await expect(heart).toHaveAttribute("aria-pressed", "true");
});

test("a press the page has no answer of its own for says why where the page cannot be read, and is made at the next one that can", async ({
  page
}) => {
  const again = await refused(page);
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  const picture = {
    name: "sea.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwAEAQH/7yMK/gAAAABJRU5ErkJggg==",
      "base64"
    )
  };
  const file = page.locator('main search input[type="file"]');
  const asked = reads(page);
  await file.setInputFiles(picture);
  await expect(lineOf(page)).toHaveText("Something went wrong. Try again.");
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  // once: it waits for the reader to ask again
  await page.waitForTimeout(800);
  expect(asked.api.filter(path => LIST_DATA.test(path.split("?")[0]!))).toHaveLength(1);
  await again();
  await file.setInputFiles(picture);
  await expect(page).toHaveURL(/\/palettes\?q=/);
});

test("a collection opened from a list this tab read stands whole as an effect is chosen on it", async ({
  page
}) => {
  await page.goto("/collections");
  await hydrated(page);
  // the list drawn by its own components, whose read holds each collection's first palettes
  await pickEffect(page, "Silk");
  await expect(page).toHaveURL(/\/collections\?style=silk$/);
  const title = page.locator("main [data-group] h2 a").first();
  const to = (await title.getAttribute("href"))!.split("?")[0]!;
  await title.click();
  await expect(page).toHaveURL(url => url.pathname === to);
  await expect(page.locator("main [data-back]")).toBeVisible();
  const cards = await page.locator("main article").count();
  await page.evaluate(() => {
    const seen = new Set<number>();
    Object.assign(window, { seen });
    const look = () => {
      seen.add(document.querySelectorAll("main article").length);
      requestAnimationFrame(look);
    };
    look();
  });
  await film(page);
  await pickEffect(page, "Blob");
  await expect.poll(() => now(page)).toEqual(["blob"]);
  await page.waitForTimeout(500);
  const seen = await page.evaluate(() => [...(window as unknown as { seen: Set<number> }).seen]);
  expect(seen).toEqual([cards]);
});

test("a field dragged in the menu turns the cards while it is held, on a list not touched before", async ({
  page
}) => {
  await page.goto("/palettes?style=silk");
  await hydrated(page);
  await page.getByRole("button", { name: /^Appearance/ }).click();
  const angle = page.getByRole("spinbutton", { name: "Angle" });
  await expect(angle).toBeVisible();
  // a still is named with the angle it lies at
  const turned = async () =>
    (await card(page, 1).locator("[data-fx-still]").first().getAttribute("data-fx-still"))!.split(
      "|"
    )[2];
  const box = (await angle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++)
    await page.mouse.move(box.x + box.width / 2 + step * 6, box.y + box.height / 2);
  const held = Number.parseInt(await angle.inputValue(), 10);
  expect(held).toBeGreaterThan(0);
  await expect.poll(turned).toBe(String(held));
  await page.mouse.up();
});

test("a search made on a page of components leaves its reader in the field of the page that comes", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main");
  await pickEffect(page, "Silk");
  await expect.poll(async () => (await standing(page, "main")).some(Boolean)).toBe(false);
  const field = page.locator('main search input[type="search"]');
  let answer = () => {};
  const answered = new Promise<void>(done => {
    answer = done;
  });
  await page.route(
    url => url.searchParams.get("q") === "blue",
    async route => {
      await answered;
      await route.continue();
    }
  );
  await field.fill("blue");
  const asked = page.waitForRequest(request => /[?&]q=blue\b/.test(request.url()));
  await field.press("Enter");
  await asked;
  // an answer asked for before may land meanwhile and write the field, which is nobody's typing
  await field.evaluate(input => {
    (input as HTMLInputElement).value = "#0000ff";
  });
  answer();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Blue/);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("blue");
});

test("the header's swatch follows the list's view once a palette of it is selected", async ({
  page
}) => {
  await page.goto("/palettes?style=radialSwatches&steps=6");
  await hydrated(page);
  const swatch = () =>
    page
      .getByRole("button", { name: /^Appearance/ })
      .evaluate(el =>
        [el, ...el.querySelectorAll("*")]
          .map(one => getComputedStyle(one).backgroundImage)
          .find(image => image.includes("gradient"))
      );
  await card(page, 1)
    .getByRole("button", { name: "Add to selection", includeHidden: true })
    .evaluate(el => (el as HTMLElement).click());
  await expect(page.locator('main [data-selected="end"] button')).toBeVisible();
  expect(await swatch()).toMatch(/^radial-gradient/);
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect.poll(swatch).toMatch(/^linear-gradient/);
});

test("an effect rested on, chosen and let go turns every card at once, none empty between", async ({
  page
}) => {
  await page.goto("/ocean-gradients");
  await hydrated(page);
  const tile = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await expect(tile("Papercut")).toBeVisible();
  await film(page);
  const plain = await cut(page);
  expect(plain).not.toContain("papercut");
  await tile("Papercut").hover();
  await expect.poll(() => now(page)).toEqual(["papercut"]);
  await tile("Papercut").click();
  await expect(page).toHaveURL(/\?style=papercut$/);
  await tile("Radial").click();
  await expect(page).toHaveURL(/\?style=radialGradient$/);
  await expect.poll(() => now(page)).toEqual(["radial"]);
  expect(await cut(page)).not.toContain("empty");
  await page.goto("/ocean-gradients?style=papercut");
  await hydrated(page);
  await film(page);
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect.poll(() => now(page)).toEqual(plain);
  await expect(page).toHaveURL(/\/ocean-gradients$/);
  expect(await cut(page)).not.toContain("empty");
});

test("a list of components returned to with an effect chosen in the editor since takes it on every card at once", async ({
  page
}) => {
  await page.goto("/palettes?style=blob");
  await hydrated(page);
  await mark(page, "main article");
  // the effect let go wakes the page whole
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
  await card(page, 1)
    .locator('a[aria-label^="Edit "]')
    .evaluate(el => (el as HTMLElement).click());
  // the palette's page itself: the list stands under its address until it is drawn
  await expect(page.getByRole("group", { name: "Palette actions" }).first()).toBeVisible();
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Silk", exact: true }).click();
  await expect(page).toHaveURL(/style=silk/);
  await page.keyboard.press("Escape");
  // a phone's processor, which draws the cards' stills over several frames
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await film(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/palettes\?style=silk$/);
  await expect.poll(() => now(page)).toEqual(["silk"]);
  await page.waitForTimeout(300);
  expect(await cut(page)).not.toContain("empty");
});

test("a card reached on a list playing an effect keeps its picture as it comes alive, and is selected, named and opened playing it", async ({
  page
}) => {
  await page.goto("/palettes?style=strings");
  await hydrated(page);
  await film(page);
  await card(page, 1).hover();
  await expect(card(page, 1)).toHaveAttribute("data-alive", "");
  await page.waitForTimeout(400);
  expect(await cut(page)).toEqual(["strings"]);
  await expect(card(page, 1).getByRole("img", { name: /, Strings$/ })).toBeVisible();
  await expect(card(page, 1).locator('a[aria-label^="Edit "]')).toHaveAttribute(
    "href",
    /\?style=strings/
  );
  await card(page, 1).getByRole("button", { name: "Add to selection" }).click();
  await expect(card(page, 1).getByRole("button", { name: "Remove from selection" })).toBeVisible();
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(kept).toContain("strings");
});

/** A card's picture as the server draws it at an address, as this browser writes its colors. */
const sentAs = (page: Page, at: number, address: string) =>
  page.evaluate(
    async ([at, address]) => {
      const own =
        document.querySelectorAll<HTMLElement>("main article [data-own]")[at]!.dataset.own!;
      const cards = new DOMParser()
        .parseFromString(await (await fetch(address)).text(), "text/html")
        .querySelectorAll<HTMLElement>("main article [data-own]");
      return [...cards].find(card => card.dataset.own === own)!.style.background;
    },
    [at, address] as const
  );

test("a soft and a grain set on the page the server drew are painted where it stands, and Reset takes them off", async ({
  page
}) => {
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  const picture = card(page, 3).locator("[data-own]");
  const painted = () => picture.evaluate(el => (el as HTMLElement).style.background);
  const saved = await painted();
  const link = card(page, 3).locator('a[aria-label^="Edit "]');
  const plain = await link.getAttribute("href");
  await page.getByRole("button", { name: /^Appearance/ }).click();
  for (const [name, value] of [
    ["Soft", "60"],
    ["Grain", "30"]
  ]) {
    await page.getByRole("spinbutton", { name }).focus();
    await page.keyboard.type(value!);
    await page.keyboard.press("Enter");
  }
  await expect(page).toHaveURL(/\?soft=60&grain=30$/);
  // blurred as the server draws the same address, and the grain a layer over it
  const sent = await sentAs(page, 3, "/palettes?soft=60&grain=30");
  expect(sent).not.toBe(saved);
  await expect.poll(painted).toBe(sent);
  const layers = page.locator('main article [data-own] > span[style*="background-image"]');
  await expect(layers).toHaveCount(24);
  await expect(layers.first()).toHaveCSS("opacity", "0.3");
  await expect(link).toHaveAttribute("href", /[?&]soft=60&grain=30/);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Reset appearance" }).click();
  await expect(page).toHaveURL(/\/palettes$/);
  await expect(layers).toHaveCount(0);
  await expect.poll(painted).toBe(saved);
  await expect(link).toHaveAttribute("href", plain!);
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
});

test("a soft set before its blur's code has come is drawn once it has, the pictures as they were until then", async ({
  page
}) => {
  let come = () => {};
  const held = new Promise<void>(done => {
    come = done;
  });
  await page.route("**/engine/src/soft.ts*", async route => {
    await held;
    await route.continue();
  });
  await page.goto("/palettes");
  await hydrated(page);
  await mark(page, "main article");
  // one the menu does not stand over: a card under the pointer comes alive and follows the blur by itself
  const plain = await sentAs(page, 2, "/palettes");
  const soft = await sentAs(page, 2, "/palettes?soft=60");
  const saw = await card(page, 2)
    .locator("[data-own]")
    .evaluateHandle((el: HTMLElement) => {
      const paints = [el.style.background];
      new MutationObserver(() => paints.push(el.style.background)).observe(el, {
        attributes: true,
        attributeFilter: ["style"]
      });
      return paints;
    });
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("spinbutton", { name: "Soft" }).focus();
  await page.keyboard.type("60");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?soft=60$/);
  // past the moment the route takes the value, which draws the page again
  await page.waitForTimeout(1200);
  expect(await saw.jsonValue()).toEqual([plain]);
  come();
  await expect.poll(async () => (await saw.jsonValue()).at(-1)).toBe(soft);
  expect((await standing(page, "main article"))[2]).toBe(true);
});

test("the palette a list was searched by follows the view in the list's title", async ({
  page
}) => {
  await page.goto("/palettes?q=kS7CQ31Do6asvY-");
  await hydrated(page);
  await mark(page, "main article");
  const pictured = page.locator('main h2 a[href^="/kS7CQ31Do6asvY-"]');
  await expect(pictured).toHaveCSS("background-image", /^linear-gradient/);
  await pickStyle(page, "Radial bands");
  await expect(pictured).toHaveCSS("background-image", /^radial-gradient/);
  await expect(pictured).toHaveAttribute("href", /\?style=radialSwatches/);
  await expect(pictured).toHaveText(/ palette$/);
  await page.keyboard.press("Escape");
  await pictured.hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    ((await pictured.textContent()) ?? "").replace(/ palette$/, "")
  );
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
});

test("a palette opened from a card the server drew is told its own view and what the list set over it", async ({
  page
}) => {
  await page.goto("/palettes?style=radialGradient&steps=5");
  await hydrated(page);
  await card(page, 2)
    .locator('a[aria-label^="Edit "]')
    .evaluate(el => (el as HTMLElement).click());
  await expect(page).toHaveURL(/\/k[\w-]+\?style=radialGradient/);
  expect(await page.evaluate(() => history.state.opened)).toMatchObject({
    set: { style: true, steps: true, angle: false }
  });
});

test("an account's own page takes the place of one playing an effect with no card empty between", async ({
  page
}) => {
  const answer = await signsIn(page);
  await page.goto("/palettes?style=papercut");
  await hydrated(page);
  await mark(page, "main article");
  await page.waitForTimeout(500);
  await film(page);
  answer();
  await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
  await page.waitForTimeout(500);
  expect(await cut(page)).toEqual(["papercut"]);
});

/* a collection's colors under its cards (features/collections/Colors.tsx) */
const strips = (page: Page) => page.locator('main [data-strips="palettes"] > li');
/** How every code on a page is written, the heading's among them. */
const written = (page: Page) =>
  page
    .locator("main [data-strips] button, main button[data-code]")
    .evaluateAll(all => [...new Set(all.map(el => /^(?:#|[a-z]+)/.exec(el.textContent!)?.[0]))]);

test("a collection's colors answer on the page the server drew: a press copies, the arrows walk, and one format writes them all", async ({
  page,
  context
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // one of a color, whose heading has its code and whose shades come first
  const listed = await (await page.request.get("/api/collections?limit=24&q=swatches")).json();
  const slugs: string[] = listed.items.map((one: { slug: string }) => one.slug);
  const slug = slugs.find(one =>
    /^(navy|brown|purple|green|beige|gray|cream)-(?:swatches|gradients)$/.test(one)
  );
  test.skip(!slug, "the local database holds no collection of one color");
  await page.goto(`/${slug}`);
  await hydrated(page);
  await mark(page, "main article, main [data-strips] > li");
  expect(await written(page)).toEqual(["#"]);
  const bars = strips(page).first().getByRole("button");
  const code = (await bars.first().textContent())!;
  await bars.first().click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await expect(bars.first()).toHaveAttribute("data-said", "Copied");
  await page.keyboard.press("ArrowDown");
  await expect(bars.nth(1)).toBeFocused();
  await expect(page.locator('main [data-strips="palettes"] button[tabindex="0"]')).toHaveCount(1);
  const format = page.getByRole("radiogroup", { name: "Color format" });
  await format.getByRole("radio", { name: "RGB" }).click();
  await expect(page.getByRole("heading", { name: "RGB codes" })).toBeVisible();
  await expect(format.getByRole("radio", { name: "RGB" })).toBeChecked();
  await expect.poll(() => written(page)).toEqual(["rgb"]);
  await page.keyboard.press("ArrowRight");
  await expect(format.getByRole("radio", { name: "HSL" })).toBeFocused();
  await expect.poll(() => written(page)).toEqual(["hsl"]);
  const heading = page.locator("main h1 ~ span button[data-code]");
  await heading.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^hsl\(/);
  await expect(heading).toHaveAttribute("data-said", "Copied");
  expect((await standing(page, "main article, main [data-strips] > li")).every(Boolean)).toBe(true);
});

test("a collection's strips follow the view set on the page the server drew, and a page moved to is written in the reader's format from its first frame", async ({
  page
}) => {
  // their code comes after several views were set, which wait for it in any order
  await page.route(/reading\/strips\.ts/, async route => {
    await expect(page).toHaveURL(/steps=12$/, { timeout: 15_000 });
    await page.waitForTimeout(300);
    await route.continue();
  });
  await page.goto("/ocean-gradients");
  await hydrated(page);
  await mark(page, "main article");
  // what each strip says: the palette's name, where it leads and its colors
  const said = () =>
    strips(page).evaluateAll(all =>
      all.map(strip => [
        strip.querySelector("a")!.textContent,
        strip.querySelector("a")!.getAttribute("href"),
        ...[...strip.querySelectorAll("button")].map(bar => bar.textContent)
      ])
    );
  await page.getByRole("button", { name: /^Appearance/ }).click();
  for (const [name, style] of [
    ["Radial bands", "radialSwatches"],
    ["Angular bands", "angularSwatches"],
    ["Radial", "radialGradient"],
    ["Linear bands", "linearSwatches"]
  ] as const) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`style=${style}$`));
    // its links stand in the view, and its strips' names and colors wait for their code
    await expect(strips(page).locator("a").first()).toHaveAttribute("href", new RegExp(style));
  }
  await page.getByRole("spinbutton", { name: "Steps" }).focus();
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/style=linearSwatches&steps=12$/);
  // as the server writes them at that address: the names given stand, the ones of the colors follow the view
  const sent = await page.evaluate(async () => {
    const page = await (await fetch(location.href)).text();
    return [
      ...new DOMParser()
        .parseFromString(page, "text/html")
        .querySelectorAll('main [data-strips="palettes"] > li')
    ].map(strip => [
      strip.querySelector("a")!.textContent,
      strip.querySelector("a")!.getAttribute("href"),
      ...[...strip.querySelectorAll("button")].map(bar => bar.textContent)
    ]);
  });
  await expect.poll(said).toEqual(sent);
  expect((await standing(page, "main article")).every(Boolean)).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "RGB" }).click();
  await page.locator("main [data-back] a").click();
  await expect(page).toHaveURL(/\/collections/);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      for (const code of document.querySelectorAll("main [data-strips] button span"))
        if (
          getComputedStyle(code).visibility === "visible" &&
          !seen.includes(code.textContent![0]!)
        )
          seen.push(code.textContent![0]!);
      document.querySelector("main [data-strips]")?.scrollIntoView();
      requestAnimationFrame(look);
    };
    look();
  });
  await page.locator('main [data-group] h2 a:not([href^="/ocean-gradients"])').first().click();
  await expect(page.getByRole("heading", { name: "RGB codes" })).toBeVisible();
  await expect.poll(() => written(page)).toEqual(["rgb"]);
  // the strips on screen were never in another, from the first frame they stood
  const first = await page.evaluate(() => (window as unknown as { seen: string[] }).seen[0]);
  expect(first).toBe("r");
});

test.describe("a private collection of the site's own", () => {
  // e2e/private-collection.sql
  const ADDRESS = "/unlisted-gradients";
  /** Opened by its address, and by a link inside the site. */
  const ways: [string, (page: Page) => Promise<unknown>][] = [
    ["by its address", page => page.goto(ADDRESS)],
    [
      "by a link inside the site",
      async page => {
        await page.goto("/collections");
        await hydrated(page);
        await page.evaluate(to => {
          const link = document.createElement("a");
          link.href = to;
          document.querySelector("main")!.append(link);
          link.click();
        }, ADDRESS);
        await page.waitForURL(url => url.pathname === ADDRESS);
      }
    ]
  ];
  for (const [way, open] of ways) {
    test(`opened ${way} says it is private to a reader signed out, and is not found by an account`, async ({
      page
    }) => {
      await open(page);
      const heading = page.getByRole("heading", { level: 1 });
      await expect(heading).toHaveText("This collection is private.");
      await hydrated(page);
      await page.waitForTimeout(1000);
      await expect(heading).toHaveText("This collection is private.");
      const answer = await signsIn(page);
      await open(page);
      answer();
      await expect(heading).toHaveText("Collection not found");
    });

    test(`opened ${way} is an admin's to change`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ ...adminSession(), url: baseURL! }]);
      await open(page);
      await expect(page.getByRole("heading", { name: "Unlisted gradients" })).toBeVisible();
      await expect(page.locator("main article")).toHaveCount(3);
      await expect(page.getByRole("button", { name: "Delete collection" })).toBeVisible();
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
    });
  }
});

/* the looks palettes were saved in: a collection of the test admin's own, made for these and taken away after */
test.describe("a collection whose palettes were saved in looks of their own", () => {
  test.describe.configure({ mode: "serial" });
  let api: APIRequestContext;
  let slug = "";
  const LOOKS = [
    { seed: "kS7CQ31Do6asvY-", angle: 30, look: "style=glass&angle=30" },
    { seed: "kSEiS3qzo6dQvY-", angle: 90, look: "style=blob&frost=0.5&shape=12" },
    { seed: "kWTATrcQ7MeMxv1MwbbLKq84", angle: 45, look: "angle=45&soft=40&grain=30" },
    { seed: "kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ", angle: 90, look: "style=silk" },
    { seed: "kWs2um4jE-G62O7xwb3bkk-4", angle: 90 }
  ];
  test.beforeAll(async ({ playwright, baseURL }) => {
    const { name, value } = adminSession();
    api = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { Cookie: `${name}=${value}`, Origin: new URL(baseURL!).origin }
    });
    const made = await api.post("/api/collections", {
      data: {
        title: `Looks for the tests ${Date.now().toString(36)}`,
        visibility: "public",
        items: LOOKS.map(item => ({ style: "linearGradient", steps: 7, ...item }))
      }
    });
    expect(made.status(), await made.text()).toBe(201);
    slug = (await made.json()).collection.slug;
  });
  test.afterAll(async () => {
    if (slug) await api.delete(`/api/collections/${slug}`);
    await api.dispose();
  });
  /** What each palette's card plays and how it opens, by its seed. */
  const cards = (page: Page) =>
    page.locator("main article").evaluateAll(all =>
      Object.fromEntries(
        all.map(el => [
          el.querySelector<HTMLElement>("[data-own]")!.dataset.own!.split(" ")[0]!,
          {
            plays: el.querySelector<HTMLElement>("[data-kind]")?.dataset.kind ?? "",
            grain: el.querySelectorAll('[data-own] > span[style*="background-image"]').length,
            opens: el.querySelector('a[href*="/k"]')!.getAttribute("href")!.split("?")[1] ?? "",
            stood: !!(el as HTMLElement & { stood?: boolean }).stood
          }
        ])
      )
    );
  const [GLASS, BLOB, SOFT, SILK, PLAIN] = LOOKS.map(({ seed }) => seed) as [
    string,
    string,
    string,
    string,
    string
  ];

  test("plays them as the server sent it, gives way to a view set for every palette, and plays them again", async ({
    page
  }) => {
    const asked = reads(page);
    await page.goto(`/${slug}`);
    await hydrated(page);
    await mark(page, "main article");
    const saved = await cards(page);
    expect(saved).toMatchObject({
      [GLASS]: { plays: "glass", opens: "style=glass&angle=30", grain: 0 },
      [BLOB]: { plays: "blob", opens: "style=blob&frost=0.5&shape=12", grain: 0 },
      [SOFT]: { plays: "", opens: "angle=45&soft=40&grain=30", grain: 1 },
      [SILK]: { plays: "silk", opens: "style=silk", grain: 0 },
      [PLAIN]: { plays: "", opens: "", grain: 0 }
    });
    await film(page);
    await expect.poll(async () => (await now(page)).includes("empty")).toBe(false);
    await page.getByRole("button", { name: /^Appearance/ }).click();
    await page.getByRole("button", { name: "Radial", exact: true }).click();
    await expect(page).toHaveURL(/\?style=radialGradient$/);
    await expect
      .poll(async () =>
        Object.values(await cards(page)).every(
          ({ plays, grain, opens }) => !plays && !grain && opens.startsWith("style=radialGradient")
        )
      )
      .toBe(true);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Reset appearance" }).click();
    await expect(page).toHaveURL(new RegExp(`/${slug}$`));
    // the page itself stood: the palettes that play nothing of their own are the server's cards still
    const stood = { [GLASS]: false, [BLOB]: false, [SOFT]: true, [SILK]: false, [PLAIN]: true };
    await expect
      .poll(() => cards(page))
      .toEqual(
        Object.fromEntries(
          Object.entries(saved).map(([seed, card]) => [seed, { ...card, stood: stood[seed] }])
        )
      );
    expect(await cut(page)).not.toContain("empty");
    expect(
      asked.api.filter(path => !/palette-(?:facts|credit)|like-counts|used/.test(path))
    ).toEqual([]);
  });

  test("Add all takes each palette in the look its card shows", async ({ page }) => {
    await page.goto(`/${slug}`);
    await hydrated(page);
    const taken = () =>
      page.evaluate(() => {
        const held = JSON.parse(localStorage.getItem("grabient-keyframe-exports") ?? "{}");
        type Held = { seed: string; soft?: number; grain?: number; effect?: { kind: string } };
        return Object.fromEntries(
          ((held.items ?? []) as Held[]).map(({ seed, soft, grain, effect }) => [
            seed,
            [effect?.kind ?? "", soft ?? 0, grain ?? 0]
          ])
        );
      });
    await page.getByRole("button", { name: "Add all to selection" }).press("Enter");
    await expect(page.getByRole("button", { name: "Remove all from selection" })).toBeVisible();
    expect(await taken()).toEqual({
      [GLASS]: ["glass", 0, 0],
      [BLOB]: ["blob", 0, 0],
      [SOFT]: ["", 40, 30],
      [SILK]: ["silk", 0, 0],
      [PLAIN]: ["", 0, 0]
    });
  });

  test("the home draws it plain, on its own document and in the groups that join it, and its list in those looks", async ({
    page
  }) => {
    const title = (await (await api.get(`/api/collections/${slug}`)).json()).title as string;
    const q = encodeURIComponent(title);
    const kept = (html: string) => {
      const group = html.split(`data-group="${slug}"`)[1]!.split("data-group=")[0]!;
      return [...group.matchAll(/data-own="([^"]*)"/g)].map(([, own]) => own!.split(" ")[4] ?? "");
    };
    const at = async (path: string) => kept(await (await page.request.get(path)).text());
    const plain = LOOKS.map(() => "");
    expect(await at(`/?q=${q}`)).toEqual(plain);
    expect(await at(`/api/groups?q=${q}&page=1&from=0`)).toEqual(plain);
    expect(
      (await at(`/api/groups?q=${q}&page=1&from=0&sort=popular`)).filter(Boolean)
    ).toHaveLength(4);
  });

  test("a card of one comes alive playing it, and is selected in it", async ({ page }) => {
    await page.goto(`/${slug}`);
    await hydrated(page);
    await film(page);
    const one = page.locator(`main article:has([data-own^="${BLOB} "])`);
    await one.hover();
    await expect(one).toHaveAttribute("data-alive", "");
    await expect(one.getByRole("img", { name: /, Blob$/ })).toBeVisible();
    await page.waitForTimeout(300);
    expect(await cut(page)).not.toContain("empty");
    await one.getByRole("button", { name: "Add to selection" }).click();
    await expect(one.getByRole("button", { name: "Remove from selection" })).toBeVisible();
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toContain("blob");
  });
});

test.describe("on a phone", () => {
  const { viewport, userAgent, hasTouch, isMobile, deviceScaleFactor } = devices["Pixel 7"];
  test.use({ viewport, userAgent, hasTouch, isMobile, deviceScaleFactor });

  test("a style a finger picks on an account's live page is drawn on every card once, as on the page the server drew", async ({
    page
  }) => {
    const answer = await signsIn(page);
    await page.goto("/palettes");
    await hydrated(page);
    await mark(page, "main article");
    answer();
    await expect.poll(async () => (await standing(page, "main article")).some(Boolean)).toBe(false);
    await page.getByRole("button", { name: /^Appearance/ }).tap();
    const tile = page.getByRole("button", { name: "Radial", exact: true });
    await expect(tile).toBeVisible();
    const drawn = await card(page, 0)
      .getByRole("img")
      .first()
      .evaluateHandle((el: HTMLElement) => {
        const paints: string[] = [];
        new MutationObserver(() => {
          const paint = el.style.backgroundImage;
          if (paint !== paints.at(-1)) paints.push(paint);
        }).observe(el, { attributes: true, attributeFilter: ["style"] });
        return paints;
      });
    await tile.tap();
    await expect(page).toHaveURL(/[?&]style=radialGradient/);
    await expect(card(page, 0).locator('a[aria-label^="Edit "]')).toHaveAttribute(
      "href",
      /style=radialGradient/
    );
    const paints = await drawn.jsonValue();
    expect(paints).toHaveLength(1);
    expect(paints[0]).toMatch(/^radial-gradient/);
  });

  for (const address of ["/palettes", "/collections"])
    test(`an effect a finger picks on ${address} turns every card in the window at once, by the components of the cards near it alone`, async ({
      page
    }) => {
      /* the cards the page's templates are cloned for */
      await page.addInitScript(() => {
        const made = { cards: 0 };
        Object.assign(window, { made });
        for (const [kind, name] of [
          [Node.prototype, "cloneNode"],
          [Document.prototype, "importNode"]
        ] as const) {
          const own = (kind as unknown as Record<string, (...args: unknown[]) => Node>)[name]!;
          Object.assign(kind, {
            [name](this: Node, ...args: unknown[]) {
              const copy = own.apply(this, args);
              if (copy.nodeName === "ARTICLE") made.cards++;
              return copy;
            }
          });
        }
      });
      await page.goto(address);
      await hydrated(page);
      await mark(page, "main article");
      await page.evaluate(() => scrollTo(0, 900));
      await page.getByRole("button", { name: /^Appearance/ }).tap();
      const tile = page.getByRole("button", { name: "Silk", exact: true });
      await expect(tile).toBeVisible();
      const made = () =>
        page.evaluate(() => (window as unknown as { made: { cards: number } }).made.cards);
      const before = await made();
      await film(page);
      const depth = await page.evaluate(() => scrollY);
      await tile.tap();
      await expect.poll(() => now(page)).toEqual(["silk"]);
      expect(await cut(page)).not.toContain("empty");
      expect((await standing(page, "main article")).some(Boolean)).toBe(false);
      // a screen of them each way, and no desktop's rows
      expect((await made()) - before).toBeGreaterThan(0);
      expect((await made()) - before).toBeLessThanOrEqual(14);
      expect(await page.evaluate(() => scrollY)).toBe(depth);
    });

  test("the way back up stands clear of the selection's floating press", async ({ page }) => {
    await page.goto("/palettes");
    await hydrated(page);
    await card(page, 0)
      .getByRole("button", { name: "Add to selection", includeHidden: true })
      .evaluate(el => (el as HTMLElement).click());
    const press = page.locator(
      'main ~ * [data-selection] button, main [data-selected="float"] button'
    );
    await expect(press.first()).toBeVisible();
    await page.evaluate(() => scrollTo(0, 2500));
    const up = page.getByRole("button", { name: "Back to top" });
    await expect(up).toBeVisible();
    await expect
      .poll(async () => {
        const [above, below] = [(await up.boundingBox())!, (await press.first().boundingBox())!];
        return above.y + above.height <= below.y;
      })
      .toBe(true);
  });

  /** The room kept for the presses floating at the screen's foot: what a control the keyboard reaches is kept above, and
      what stands under the links at the page's end. */
  const roomFor = (page: Page) =>
    page.evaluate(() => [
      getComputedStyle(document.documentElement).scrollPaddingBottom,
      getComputedStyle(document.querySelector("footer")!).paddingBottom
    ]);
  for (const [path, up] of [
    ["/palettes", true],
    ["/collections", true],
    ["/", true],
    ["/ocean-gradients", false]
  ] as const)
    test(`${path} keeps room for the presses that float over it, and no more than stand there`, async ({
      page
    }) => {
      await page.goto(path);
      await hydrated(page);
      const [always, rest] = await roomFor(page);
      expect(always).toBe("120px");
      await page.evaluate(() => scrollTo(0, 2500));
      // a collection has no way back up of its own
      await expect.poll(() => roomFor(page)).toEqual(["120px", up ? "60px" : rest]);
      await card(page, 0)
        .getByRole("button", { name: "Add to selection", includeHidden: true })
        .evaluate(el => (el as HTMLElement).click());
      await expect.poll(() => roomFor(page)).toEqual(["120px", up ? "116px" : "60px"]);
      if (!up) return;
      await page.evaluate(() => scrollTo(0, 0));
      await expect.poll(() => roomFor(page)).toEqual(["120px", "60px"]);
    });

  /** Goes on down a list until some of what stands above its reader is passed over, and rests a little above its end,
      where nothing more joins. */
  const goDown = async (page: Page, passed: number) => {
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            scrollTo(0, document.documentElement.scrollHeight);
            return document.querySelectorAll("main [data-far]").length;
          }),
        { timeout: 40_000, intervals: [150] }
      )
      .toBeGreaterThanOrEqual(passed);
    await page.evaluate(() => scrollBy(0, -4000));
    let had = -1;
    await expect
      .poll(
        async () => {
          const before = had;
          had = await page.locator("main article").count();
          return had === before;
        },
        { intervals: [400] }
      )
      .toBe(true);
  };
  /** Each block that was passed over: the height it is passed over at, or with `drawn` the one it has drawn. */
  const heights = (page: Page, drawn = false) =>
    page.locator("main [data-far]").evaluateAll((all, drawn) => {
      const over = (value: string) => {
        for (const el of all as HTMLElement[]) el.style.contentVisibility = value;
      };
      if (drawn) over("visible");
      const read = all.map(el => {
        const name = (el as HTMLElement).dataset.group ?? `${el.childElementCount} cells`;
        return `${name} ${Math.round(el.getBoundingClientRect().height)}`;
      });
      if (drawn) over("");
      return read;
    }, drawn);
  for (const [path, passed] of [
    ["/palettes", 2],
    ["/collections", 9]
  ] as const)
    test(`what a finger has come past on ${path} is passed over where it stood, and is there again on the way back`, async ({
      page
    }) => {
      test.setTimeout(90_000);
      await page.goto(path);
      await hydrated(page);
      await goDown(page, passed);
      const far = page.locator("main [data-far]");
      const skipped = await far.evaluateAll(
        all =>
          all.filter(
            el => !el.querySelector("article")!.checkVisibility({ contentVisibilityAuto: true })
          ).length
      );
      expect(skipped).toBeGreaterThan(0);
      expect(await heights(page)).toEqual(await heights(page, true));
      // a card among them, on the way back up: seen, opened by a tap, and its like answers over the whole of its box
      const back = far.first().locator("article:visible").last();
      await back.evaluate(el => scrollTo(0, el.getBoundingClientRect().top + scrollY - 200));
      await expect(back.locator("[data-own]")).toBeInViewport();
      const like = back.locator("button[aria-pressed]").last();
      const edge = await like.evaluate(el => {
        const { right, top, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(right - 2, top + height / 2));
      });
      expect(edge).toBe(true);
      const top = () => back.evaluate(el => Math.round(el.getBoundingClientRect().top));
      const stood = await top();
      await back.locator("[data-own]").tap();
      await expect(back.locator("[data-open]")).toHaveCount(1);
      expect(await top()).toBe(stood);
    });

  /** The palette on the card under the reader's eyes, a third of the way down the screen, and whether one is in view. */
  const underEyes = (page: Page) =>
    page.evaluate(() => {
      for (let y = innerHeight * 0.2; y < innerHeight; y += 80) {
        const card = document.elementFromPoint(innerWidth * 0.12, y)?.closest("article");
        if (card) return card.querySelector<HTMLElement>("[data-own]")!.dataset.own!.split(" ")[0]!;
      }
      return "";
    });
  /** How far down the screen its card stands: the nearest of them, where more than one collection has it. */
  const topOf = (page: Page, seed: string) =>
    page.evaluate(
      seed =>
        [...document.querySelectorAll(`main article [data-own^="${CSS.escape(seed)} "]`)]
          .map(own => own.closest("article")!.getBoundingClientRect().top)
          .sort((a, b) => Math.abs(a) - Math.abs(b))[0]!,
      seed
    );
  const inView = (page: Page, seed: string) =>
    page.evaluate(
      seed =>
        // a palette may stand in more than one collection of a list
        [...document.querySelectorAll(`main article [data-own^="${CSS.escape(seed)} "]`)].some(
          own => {
            const { top, bottom } = own.closest("article")!.getBoundingClientRect();
            return bottom > 60 && top < innerHeight;
          }
        ),
      seed
    );
  for (const [path, passed] of [
    ["/palettes", 2],
    ["/collections", 9]
  ] as const)
    test(`a phone turned over deep in ${path} keeps what its reader looks at, and lays out all they came past at its new width`, async ({
      page
    }) => {
      test.setTimeout(90_000);
      await page.goto(path);
      await hydrated(page);
      await goDown(page, passed);
      const upright = page.viewportSize()!;
      const over = { width: upright.height, height: upright.width };
      const turned = (width: number) =>
        page
          .locator("main [data-far]")
          .evaluateAll(
            (all, width) => all.every(el => (el as HTMLElement).dataset.far === String(width)),
            width
          );
      // the place is noted once the scroll has rested
      await page.waitForTimeout(400);
      const seen = await underEyes(page);
      expect(seen).not.toBe("");
      // a tap has the card drawn by its own component, in its place
      const at = await page.evaluate(() => {
        for (let y = innerHeight * 0.2; y < innerHeight; y += 20)
          if (document.elementFromPoint(innerWidth * 0.12, y)?.matches("article [data-own]"))
            return { x: innerWidth * 0.12, y: y + 20 };
        return null;
      });
      await page.touchscreen.tap(at!.x, at!.y);
      await expect(page.locator("main article[data-alive]")).toHaveCount(1);
      const stood = await topOf(page, seen);
      await page.setViewportSize(over);
      await expect.poll(() => turned(over.width)).toBe(true);
      await expect.poll(() => inView(page, seen)).toBe(true);
      expect(await heights(page)).toEqual(await heights(page, true));
      // turned back, it stands where it stood; and what the reader has scrolled to meanwhile is what they look at
      await page.waitForTimeout(400);
      await page.setViewportSize(upright);
      await expect.poll(() => turned(upright.width)).toBe(true);
      await expect.poll(async () => Math.abs((await topOf(page, seen)) - stood)).toBeLessThan(2);
      await page.evaluate(() => scrollBy(0, -700));
      await page.waitForTimeout(400);
      const next = await underEyes(page);
      await page.setViewportSize(over);
      await expect.poll(() => turned(over.width)).toBe(true);
      await expect.poll(() => inView(page, next)).toBe(true);
    });

  test("a list left deep, on a phone turned over before Back, is laid out at the new width", async ({
    page
  }) => {
    test.setTimeout(90_000);
    await page.goto("/palettes");
    await hydrated(page);
    await goDown(page, 2);
    const upright = page.viewportSize()!;
    const over = { width: upright.height, height: upright.width };
    /* the cards that stand alone in their row: at two columns, the last at most */
    const alone = () =>
      page.locator("main [data-count] article, main [data-lead]").evaluateAll(all => {
        const tops = all.map(el => Math.round(el.getBoundingClientRect().top));
        return tops.filter(top => tops.filter(other => other === top).length === 1).length;
      });
    expect(await alone()).toBeGreaterThan(100);
    await page.evaluate(() => {
      document.querySelector<HTMLAnchorElement>('main nav a[href="/palettes/rising"]')!.click();
    });
    await expect(page).toHaveURL(/\/palettes\/rising$/);
    await page.setViewportSize(over);
    await page.goBack();
    await expect(page).toHaveURL(/\/palettes$/);
    await expect.poll(alone).toBeLessThanOrEqual(1);
    expect(await heights(page)).toEqual(await heights(page, true));
  });

  test("a tap on a card the server drew has it say what is known of its palette: its title over its age", async ({
    page
  }) => {
    const asked: (string | null)[] = [];
    await page.route(
      url => url.pathname === "/api/palette-facts",
      route => {
        asked.push(new URL(route.request().url()).searchParams.get("seed"));
        const view = { style: "linearGradient", steps: 7, angle: 90 };
        return route.fulfill({
          json: {
            written: { title: "Harbor at six", view },
            heldBy: [],
            likes: 3,
            readAt: Date.now()
          }
        });
      }
    );
    await page.goto("/palettes");
    await hydrated(page);
    const seed = await seedOf(page, 1);
    await card(page, 1).locator("[data-own]").tap();
    const title = card(page, 1).getByText("Harbor at six");
    await expect(title).toHaveCSS("opacity", "1");
    await expect(card(page, 1).locator("[data-age]")).toHaveCSS("opacity", "0");
    expect(asked).toEqual([seed]);
  });

  test("a tap opens a card's corners where it stands, and a tap on another moves them there", async ({
    page
  }) => {
    await page.goto("/palettes");
    await hydrated(page);
    const open = page.locator("main article [data-open]");
    await card(page, 0).locator("[data-own]").tap();
    await expect(open).toHaveCount(1);
    await expect(card(page, 0).locator("[data-open]")).toHaveCount(1);
    await expect(page.locator("main article[data-alive]")).toHaveCount(1);
    await expect(card(page, 0).locator("[data-open]")).toHaveCount(1);
    await card(page, 1).locator("[data-own]").tap();
    await expect(open).toHaveCount(1);
    await expect(card(page, 1).locator("[data-open]")).toHaveCount(1);
  });
});

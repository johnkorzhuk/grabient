import { expect, onTestFinished, test, vi } from "vitest";
import type { LongFrame, PressEntry } from "./slow-press.ts";

/* the account's module reads the browser's storage and the session: a visit here is a reader's unless a test says */
const signedIn = { admin: false };
vi.mock("../features/account/session.ts", () => ({ adminAccount: () => signedIn.admin }));

type Entry = (PressEntry | LongFrame) & { entryType: string };

/** One event of a press as the browser tells it: begun at `at`, answered on screen `ms` later, after waiting `delay`
    for its code and running it for `processing`. */
const event = (
  name: string,
  id: number,
  at: number,
  ms: number,
  { delay = 0, processing = 8, target = null as unknown } = {}
): Entry => ({
  entryType: "event",
  name,
  interactionId: id,
  startTime: at,
  duration: ms,
  processingStart: at + delay,
  processingEnd: at + delay + processing,
  target
});

/** An element as far as a press's name reads one. `closest` finds the nearest control as the browser's would. */
interface Fake {
  localName: string;
  parentElement: Fake | null;
  textContent: string;
  getAttribute(name: string): string | null;
  closest(): Fake | null;
}
function element(
  tag: string,
  attributes: Record<string, string> = {},
  parent: Fake | null = null
): Fake {
  const control = (at: Fake) =>
    /^(button|a|input|select|textarea|summary|label)$/.test(at.localName) ||
    at.getAttribute("role") !== null ||
    at.getAttribute("tabindex") !== null;
  const node: Fake = {
    localName: tag,
    parentElement: parent,
    textContent: "Ada's secret palette",
    getAttribute: name => attributes[name] ?? null,
    closest() {
      let at: Fake | null = node;
      while (at && !control(at)) at = at.parentElement;
      return at;
    }
  };
  return node;
}

const TOLD = ["event", "first-input", "long-animation-frame"];

/** A page's visit as the browser starts it at `address`: the observer's entries are the test's to tell, the clock its
    to set, and `sent` what the page has posted. `browser` is what the navigator says beside a reader's own, `tells`
    the kinds of entry the browser has, and `behind` a tab opened behind another. */
async function visit(
  address: string,
  {
    browser = {} as Record<string, unknown>,
    tells = TOLD,
    behind = false,
    zone = "America/Chicago" as string | null
  } = {}
) {
  onTestFinished(() => void vi.unstubAllGlobals());
  vi.resetModules();
  /* the device's time zone, which decides whether its memory and cores are read: the rest of Intl stays the real one */
  const intl = Object.create(Intl);
  intl.DateTimeFormat = () => ({ resolvedOptions: () => ({ timeZone: zone ?? undefined }) });
  vi.stubGlobal("Intl", intl);
  signedIn.admin = false;
  const sent: Record<string, unknown>[] = [];
  const page = {
    now: 0,
    visibility: behind ? "hidden" : "visible",
    /** entries the browser holds and has not told yet, as a page hidden mid-press finds them */
    pending: [] as Entry[],
    observed: [] as Record<string, unknown>[],
    disconnected: false
  };
  let told: (list: { getEntries(): Entry[] }) => void = () => {};
  class Observer {
    static supportedEntryTypes = tells;
    constructor(callback: typeof told) {
      told = callback;
    }
    observe(options: Record<string, unknown>) {
      page.observed.push(options);
    }
    takeRecords() {
      return page.pending.splice(0);
    }
    disconnect() {
      page.disconnected = true;
    }
  }
  const windowEvents = new EventTarget();
  const documentEvents = new EventTarget();
  vi.stubGlobal("PerformanceObserver", Observer);
  vi.stubGlobal("performance", { now: () => page.now });
  vi.stubGlobal("location", new URL(address));
  vi.stubGlobal("navigator", { onLine: true, hardwareConcurrency: 8, deviceMemory: 4, ...browser });
  vi.stubGlobal("addEventListener", windowEvents.addEventListener.bind(windowEvents));
  vi.stubGlobal("removeEventListener", windowEvents.removeEventListener.bind(windowEvents));
  vi.stubGlobal("document", {
    get visibilityState() {
      return page.visibility;
    },
    addEventListener: documentEvents.addEventListener.bind(documentEvents)
  });
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    expect(path).toBe("/api/slow-press");
    expect(init).toMatchObject({ method: "POST", keepalive: true, credentials: "omit" });
    sent.push(JSON.parse(String(init.body)));
    return Promise.resolve(new Response(null, { status: 204 }));
  });
  const presses = await import("./slow-press.ts");
  presses.installSlowPress();
  /* the router, as far as the presses hear of it: each write of its history, with its address and what kind it was */
  const heard: ((change: {
    location: { pathname: string; search: string };
    action: { type: string };
  }) => void)[] = [];
  presses.pressesThrough({
    history: { subscribe: (hear: (typeof heard)[number]) => heard.push(hear) }
  } as never);
  return {
    ...presses,
    page,
    sent,
    tell: (...entries: Entry[]) => told({ getEntries: () => entries }),
    /** The reader moves to `to` within the app at `at`: a page pushed, unless the router says another kind of write.
        As @tanstack/history tells it, Back and Forward come once the browser's address has changed, while a push or a
        rewrite is told first and its address written a moment later. */
    move(to: string, at: number, type = "PUSH") {
      page.now = at;
      const next = new URL(to, address);
      const queued = type === "PUSH" || type === "REPLACE";
      if (!queued) vi.stubGlobal("location", next);
      for (const hear of heard)
        hear({ location: { pathname: next.pathname, search: next.search }, action: { type } });
      if (queued) vi.stubGlobal("location", next);
    },
    hide() {
      page.visibility = "hidden";
      documentEvents.dispatchEvent(new Event("visibilitychange"));
    },
    show() {
      page.visibility = "visible";
      documentEvents.dispatchEvent(new Event("visibilitychange"));
    },
    leave: () => windowEvents.dispatchEvent(new Event("pagehide")),
    press(target: unknown, at: number) {
      const down = new Event("pointerdown");
      Object.defineProperties(down, { timeStamp: { value: at }, target: { value: target } });
      windowEvents.dispatchEvent(down);
    }
  };
}

test("a press takes as long as its longest event, and a visit tells its slowest with the parts of the wait", async () => {
  const page = await visit("https://grabient.com/palettes");
  expect(page.page.observed).toEqual([
    { type: "event", buffered: true, durationThreshold: 40 },
    { type: "first-input", buffered: true },
    { type: "long-animation-frame", buffered: true }
  ]);
  page.pressesLive();
  page.tell(
    // one press: the pointer down, up, and the click, each told apart
    event("pointerdown", 7, 5000, 48),
    event("pointerup", 7, 5080, 120, { delay: 16, processing: 72 }),
    event("click", 7, 5080, 64),
    // an event that is no press: a pointer moving over the page
    event("pointerenter", 0, 5200, 900)
  );
  // a key, told later: 200 ms before its code began, 56 in it, 40 until the screen showed it
  page.tell(event("keydown", 14, 9000, 296, { delay: 200, processing: 56 }));
  page.tell(event("keyup", 14, 9100, 48));
  page.hide();
  expect(page.sent).toEqual([
    {
      page: "palettes",
      phase: "settled",
      kind: "keyboard",
      what: "gone",
      ms: 296,
      delay: 200,
      processing: 56,
      presentation: 40,
      count: 2,
      moves: 0,
      since: 9,
      memory: 4,
      cores: 8,
      script: "",
      frame: 0
    }
  ]);
});

test("the events of a press answered in one frame are one stretch of code: the release, then the click it makes", async () => {
  const page = await visit("https://grabient.com/palettes");
  page.pressesLive();
  page.tell(
    event("pointerdown", 7, 2000, 24),
    // the release's own code is a millisecond; the click's 120 follow it, and one frame shows both
    event("pointerup", 7, 2080, 136, { delay: 2, processing: 1 }),
    event("click", 7, 2084, 128, { delay: 0, processing: 120 })
  );
  page.hide();
  expect(page.sent).toMatchObject([{ ms: 136, delay: 2, processing: 122, presentation: 12 }]);
  // told the other way round, and a later frame's event of the same press left out of it
  const turned = await visit("https://grabient.com/palettes");
  turned.tell(
    event("click", 7, 2084, 128, { delay: 0, processing: 120 }),
    event("pointerup", 7, 2080, 136, { delay: 2, processing: 1 }),
    event("keyup", 7, 2300, 48, { delay: 0, processing: 40 })
  );
  turned.hide();
  expect(turned.sent).toMatchObject([{ ms: 136, delay: 2, processing: 122, presentation: 12 }]);
});

test("the browser's own count of a visit's presses is told, which holds those too quick to be told of", async () => {
  const page = await visit("https://grabient.com/");
  vi.stubGlobal("performance", { now: () => 0, interactionCount: 23 });
  page.tell(event("pointerup", 7, 800, 56));
  page.hide();
  expect(page.sent).toMatchObject([{ ms: 56, count: 23 }]);
});

test("a press is told as the page's start, as following a move to another page, or as neither", async () => {
  const start = await visit("https://grabient.com/ja/ocean-gradients");
  // pressed at 400 ms, while the page was starting: told once the start's long task let go, the frame live at 900
  start.tell(event("pointerdown", 7, 400, 560, { delay: 500 }));
  start.page.now = 900;
  start.pressesLive();
  start.tell(event("pointerdown", 14, 2000, 96));
  start.hide();
  expect(start.sent).toMatchObject([{ page: "collection", phase: "start", ms: 560, delay: 500 }]);

  const moved = await visit("https://grabient.com/?q=sunset");
  moved.pressesLive();
  moved.tell(event("pointerdown", 7, 4000, 104));
  // the press that opens the editor is answered before the move begins; the next lands in the new page's drawing
  moved.move("/kS7Q8Yy5S_SChv0/edit", 6000);
  moved.tell(event("pointerdown", 14, 5900, 152), event("pointerdown", 21, 7200, 320));
  // a move rewritten since the press was made: the press is still the editor's
  moved.move("/palettes/saved", 7400);
  moved.hide();
  expect(moved.sent).toMatchObject([{ page: "editor", phase: "moved", ms: 320, moves: 2 }]);

  // a press the browser tells of once the page it asked for is the address's: it was the list's, before the move
  const asked = await visit("https://grabient.com/palettes/rising");
  asked.pressesLive();
  asked.move("/kS7Q8Yy5S_SChv0", 5000);
  asked.tell(event("pointerdown", 7, 4900, 400));
  asked.hide();
  expect(asked.sent).toMatchObject([{ page: "rising", phase: "settled", moves: 1 }]);

  const settled = await visit("https://grabient.com/");
  settled.pressesLive();
  settled.move("/@ada/warm-sunsets", 1000, "BACK");
  // an address rewritten in place, as the editor's is with each change, is no move
  settled.move("/@ada/warm-sunsets?steps=9", 3900, "REPLACE");
  settled.tell(event("keydown", 7, 4000, 240));
  settled.hide();
  // three seconds after the move the page has drawn; an account's collection is told by its kind alone
  expect(settled.sent).toMatchObject([
    { page: "collection", phase: "settled", kind: "keyboard", moves: 1 }
  ]);
  expect(JSON.stringify(settled.sent)).not.toContain("ada");
});

test("what was pressed is told in the code's own names, never in a word, a label or an address the page shows", async () => {
  const page = await visit("https://grabient.com/palettes");
  const secret = {
    "aria-label": "Ada's secret palette",
    title: "Ada's secret palette",
    id: "secret-kS7Q8Yy5S_SChv0",
    href: "/@ada/secret?token=1",
    value: "secret",
    name: "secret",
    placeholder: "secret"
  };
  const card = element("li", { ...secret, class: "_card_15rx6_2 _wide_15rx6_9" });
  const like = element("button", { ...secret, class: "_like_mpu18_2", type: "button" }, card);
  const heart = element("svg", { class: "_icon_nlbl4_2" }, like);
  expect(page.whatOf(heart)).toBe("card/button.like");
  // an input by its type, a role, the part the code names, and a class the build left as written
  const field = element("div", { class: "_field_1ltk9_56" });
  expect(
    page.whatOf(element("input", { ...secret, type: "search", class: "_input_1ltk9_60" }, field))
  ).toBe("field/input[search].input");
  const strip = element("div", { ...secret, role: "slider", "data-part": "strip", class: "stops" });
  expect(page.whatOf(strip)).toBe("div[slider]#strip.stops");
  // nothing a control is named by: its tag, and what it stands in past a wrapper of the same name
  const row = element(
    "div",
    { class: "_row_1hkft_75" },
    element("ul", { class: "_list_1hkft_70" })
  );
  expect(page.whatOf(element("a", secret, element("span", {}, row)))).toBe("row/a");
  expect(page.whatOf(element("button", { class: "_row_1hkft_75" }, row))).toBe("list/button.row");
  // a value of a shape the code never writes is left out, whatever it holds
  expect(
    page.whatOf(element("button", { role: "Ada's secret", "data-part": "a b", class: "{secret}" }))
  ).toBe("button");
  // a key pressed with nothing in focus is the document's
  expect(page.whatOf({ nodeType: 9 })).toBe("page");
  for (const what of [heart, strip, like].map(page.whatOf))
    expect(what).not.toMatch(/secret|Ada|token|kS7Q8/i);
});

test("a press whose target the page took away is named by what the pointer last went down on", async () => {
  const page = await visit("https://grabient.com/palettes");
  const item = element("button", { role: "menuitem", class: "_item_13mwn_30" });
  page.press(item, 3000);
  // the menu closed before the browser told of the press: the release names no target
  page.tell(event("pointerup", 7, 3090, 180));
  // a press before anything was noted, and one whose pointer went down after it, are gone
  page.press(item, 9000);
  page.hide();
  expect(page.sent).toMatchObject([{ what: "button[menuitem].item", ms: 180 }]);

  const early = await visit("https://grabient.com/palettes");
  early.tell(event("pointerup", 7, 3090, 180));
  early.press(item, 5000);
  early.tell(event("pointerup", 14, 4000, 240));
  early.hide();
  expect(early.sent).toMatchObject([{ what: "gone", ms: 240 }]);
});

test("the script of the longest frame a press waited on is told by its file, never by a page's address", async () => {
  const frame = (at: number, ms: number, scripts: LongFrame["scripts"]): Entry => ({
    entryType: "long-animation-frame",
    startTime: at,
    duration: ms,
    scripts
  });
  const page = await visit("https://grabient.com/@ada/warm-sunsets");
  const start = frame(1300, 640, [
    { duration: 40, sourceURL: "https://grabient.com/assets/vendor-BnI1QEQG.js" },
    {
      duration: 560,
      sourceURL: "https://grabient.com/assets/index-DMi2wf-V.js?v=1",
      sourceFunctionName: "hydrate",
      invokerType: "module-script"
    }
  ]);
  page.tell(
    // a longer frame over before the press began, the start's frame, a shorter one the press also waited on, and
    // the longest of all, begun once the press was answered
    frame(0, 900, [{ duration: 900, sourceURL: "https://grabient.com/assets/early-a1B2c3D4.js" }]),
    start,
    event("pointerdown", 7, 1500, 520, { delay: 440 }),
    frame(1940, 80, [{ duration: 80, sourceURL: "https://grabient.com/assets/late-a1B2c3D4.js" }]),
    frame(2100, 2000, [
      { duration: 2000, sourceURL: "https://grabient.com/assets/after-a1B2c3D4.js" }
    ])
  );
  page.hide();
  expect(page.sent).toMatchObject([
    { phase: "start", script: "index.js hydrate module-script", frame: 640 }
  ]);
  const top = (sourceURL: string, more = {}) =>
    page.scriptOf(frame(0, 100, [{ duration: 100, sourceURL, ...more }]));
  // a script the document itself holds is told as the page's: its address can be an account's collection
  expect(top("https://grabient.com/@ada/warm-sunsets")).toBe("page");
  expect(top("chrome-extension://abc/inject.js", { sourceFunctionName: "spy" })).toBe("other");
  expect(top("https://grabient.com/assets/Editor-DExLs8v3.js", { sourceFunctionName: "a b" })).toBe(
    "Editor.js"
  );
  expect(page.scriptOf(frame(0, 100, []))).toBe("");
  expect(page.scriptOf(null)).toBe("");
});

test("a device's memory and cores are read only outside the time zones of places whose law asks consent", async () => {
  const { readsDevice } = await import("./slow-press.ts");
  for (const zone of [
    "America/Chicago",
    "Asia/Kolkata",
    "America/Sao_Paulo",
    "Asia/Manila",
    "Asia/Jakarta"
  ])
    expect(readsDevice(zone), zone).toBe(true);
  for (const zone of [
    "Europe/Berlin",
    "Europe/London",
    "Europe/Zurich",
    "Europe/Istanbul",
    "Atlantic/Canary",
    "Asia/Nicosia",
    "Indian/Reunion",
    "America/Toronto",
    "Asia/Shanghai",
    "Asia/Ho_Chi_Minh",
    "Etc/UTC",
    "UTC",
    "GB",
    "",
    undefined
  ])
    expect(readsDevice(zone), String(zone)).toBe(false);
  for (const zone of ["Europe/Paris", null]) {
    const page = await visit("https://grabient.com/palettes", { zone });
    page.tell(event("pointerdown", 7, 2000, 240));
    page.hide();
    expect(page.sent).toHaveLength(1);
    expect(page.sent.at(0), String(zone)).not.toHaveProperty("memory");
    expect(page.sent.at(0), String(zone)).not.toHaveProperty("cores");
  }
});

test("a visit sends once, at its first hiding after a press, and then watches no more", async () => {
  const page = await visit("https://grabient.com/palettes");
  // hidden with nothing pressed: nothing to tell, and the visit goes on
  page.hide();
  page.show();
  expect(page.sent).toEqual([]);
  expect(page.page.disconnected).toBe(false);
  page.tell(event("pointerdown", 7, 2000, 96));
  // a press the browser holds and has not told yet is read as the page hides
  page.page.pending.push(event("pointerdown", 14, 3000, 208));
  page.hide();
  expect(page.sent).toMatchObject([{ ms: 208, count: 2 }]);
  expect(page.page.disconnected).toBe(true);
  page.show();
  page.tell(event("pointerdown", 21, 9000, 400));
  page.hide();
  page.leave();
  expect(page.sent).toHaveLength(1);
});

test("a tab opened behind another counts its seconds from when it was first on screen", async () => {
  const page = await visit("https://grabient.com/palettes", { behind: true });
  page.page.now = 60_000;
  page.show();
  page.tell(event("pointerdown", 7, 64_000, 96));
  page.leave();
  expect(page.sent).toMatchObject([{ ms: 96, since: 4 }]);
});

test("a visit with no connection sends once the connection is back, and one leaving the site still sends", async () => {
  const page = await visit("https://grabient.com/palettes", { browser: { onLine: false } });
  page.tell(event("pointerdown", 7, 2000, 96));
  page.hide();
  expect(page.sent).toEqual([]);
  vi.stubGlobal("navigator", { onLine: true });
  page.leave();
  expect(page.sent).toMatchObject([{ ms: 96 }]);
});

test("nothing is watched in a browser a program drives, or one that asks not to be followed", async () => {
  for (const browser of [
    { webdriver: true },
    { globalPrivacyControl: true },
    { doNotTrack: "1" }
  ]) {
    const page = await visit("https://grabient.com/palettes", { browser });
    expect(page.page.observed, JSON.stringify(browser)).toEqual([]);
    page.pressesLive();
    page.move("/about", 100);
    page.hide();
    expect(page.sent).toEqual([]);
  }
});

test("a browser that tells of no presses is left alone, and one that tells of no long frames names no script", async () => {
  const none = await visit("https://grabient.com/palettes", { tells: ["paint", "first-input"] });
  expect(none.page.observed).toEqual([]);
  none.hide();
  expect(none.sent).toEqual([]);
  const some = await visit("https://grabient.com/palettes", { tells: ["event", "first-input"] });
  expect(some.page.observed.map(options => options.type)).toEqual(["event", "first-input"]);
  some.tell(event("pointerdown", 7, 2000, 96));
  some.hide();
  expect(some.sent).toMatchObject([{ ms: 96, script: "", frame: 0 }]);
});

test("an admin's visit is never sent: its pages hold tools no reader sees", async () => {
  const page = await visit("https://grabient.com/palettes");
  page.tell(event("pointerdown", 7, 2000, 96));
  signedIn.admin = true;
  page.hide();
  expect(page.sent).toEqual([]);
});

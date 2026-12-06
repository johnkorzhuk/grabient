import type { Place } from "@grabient/server/consent.ts";
import type { Env } from "@grabient/server/env.ts";
import { expect, test } from "vitest";
import { pressBand, slowPressOf, slowPressResponse } from "./slow-press.ts";

const PHONE =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36";
const ORIGIN = "https://grabient.test";

/** A visit's report as a page sends it. */
const report = {
  page: "collection",
  phase: "start",
  kind: "pointer",
  what: "card/button.like",
  ms: 560,
  delay: 440,
  processing: 72,
  presentation: 48,
  count: 3,
  moves: 1,
  since: 1,
  memory: 4,
  cores: 8,
  script: "index.js hydrate module-script",
  frame: 640
};

test("a report is counted as its labels and its measures", () => {
  expect(slowPressOf(report)).toEqual({
    page: "collection",
    phase: "start",
    kind: "pointer",
    what: "card/button.like",
    worst: "501-1000",
    memory: "4",
    cores: "8",
    script: "index.js hydrate module-script",
    presses: "2-3",
    since: "<2",
    measures: [560, 440, 72, 48, 640, 3, 1, 1]
  });
});

test("how long a press took is told in bands that break where Chrome's measure does", () => {
  // good to 200 ms and poor past 500; the browser tells lengths to 8 ms
  expect([0, 96, 104, 200, 208, 352, 496, 504, 1000, 1008, 60_000].map(pressBand)).toEqual([
    "0-100",
    "0-100",
    "101-200",
    "101-200",
    "201-350",
    "351-500",
    "351-500",
    "501-1000",
    "501-1000",
    "1001+",
    "1001+"
  ]);
});

test("every number is brought within bounds, and a report that tells no press is none", () => {
  const far = slowPressOf({
    ...report,
    ms: 9e9,
    delay: -5,
    processing: 51.3,
    presentation: "48",
    count: 1e9,
    moves: -3,
    since: 1e12,
    memory: 6,
    cores: 4096,
    frame: Number.NaN
  });
  expect(far).toMatchObject({
    worst: "1001+",
    memory: "",
    cores: "64",
    presses: "50+",
    since: "120+",
    // to 8 ms, as the browser tells an event's length; a part that is no number is told as none
    measures: [60_000, 0, 48, 0, 0, 9999, 0, 86_400]
  });
  // a browser that tells nothing of its device, and a visit whose count the page lost
  const bare = slowPressOf({ phase: "settled", kind: "keyboard", ms: 120 });
  expect(bare).toMatchObject({
    page: "other",
    what: "other",
    memory: "",
    cores: "",
    script: "",
    presses: "1",
    measures: [120, 0, 0, 0, 0, 1, 0, 0]
  });
  for (const none of [
    null,
    [],
    {},
    { ...report, ms: "560" },
    { ...report, ms: Number.POSITIVE_INFINITY },
    { ...report, ms: undefined },
    { ...report, phase: "late" },
    { ...report, kind: "voice" }
  ])
    expect(slowPressOf(none), JSON.stringify(none)).toBeNull();
});

test("text is kept only in the shapes the site's own code writes: anything else is told as other, or left out", () => {
  const kept = (field: "what" | "script" | "page", value: unknown) =>
    slowPressOf({ ...report, [field]: value })?.[field];
  for (const what of [
    "button",
    "card/button.like",
    "field/input[search].input",
    "div[slider]#strip.stops",
    "row/a",
    "gone",
    "page"
  ])
    expect(kept("what", what)).toBe(what);
  for (const what of [
    "Ada's secret palette",
    "button.like Ada",
    "a[href=/@ada/secret]",
    "card/button.like?token=1",
    "https://grabient.com/@ada/secret",
    "ada@example.com",
    "x".repeat(200),
    "",
    7,
    null
  ])
    expect(kept("what", what), String(what)).toBe("other");
  expect(kept("script", "Editor.js")).toBe("Editor.js");
  // the page takes the build's hash off a file's name: a name kept whole here keeps its own words
  expect(kept("script", "video-download.js run event-listener")).toBe(
    "video-download.js run event-listener"
  );
  expect(kept("script", "Shell.tsx Shell event-listener")).toBe("Shell.tsx Shell event-listener");
  expect(kept("script", "other")).toBe("other");
  expect(kept("script", "page")).toBe("page");
  for (const script of [
    "/@ada/warm-sunsets",
    "https://grabient.com/assets/index.js",
    "index.js?token=1",
    "index.js a b c d",
    "x".repeat(200),
    7
  ])
    expect(kept("script", script), String(script)).toBe("");
  // a page is one of the kinds a visit has, never an address
  expect(kept("page", "editor")).toBe("editor");
  for (const page of ["/kS7Q8Yy5S_SChv0", "/@ada/warm-sunsets", "ocean-gradients", 7])
    expect(kept("page", page), String(page)).toBe("other");
});

/** The Worker's side of one report: what Analytics Engine was handed. */
function counting() {
  const points: { indexes: string[]; blobs: string[]; doubles: number[] }[] = [];
  const env = {
    DEPLOYMENT: "development",
    USAGE: { writeDataPoint: (point: (typeof points)[number]) => void points.push(point) }
  } as unknown as Env;
  return { env, points };
}
let asked = 0;
function post(
  body: unknown,
  {
    headers = {} as Record<string, string>,
    country = "US",
    place = undefined as Place | undefined,
    origin = ORIGIN
  } = {}
): Request {
  const request = new Request(`${ORIGIN}/api/slow-press`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": PHONE,
      "Sec-CH-UA-Mobile": "?1",
      // an address of its own, so no test spends another's allowance
      "CF-Connecting-IP": `2001:db8:5107:${(++asked).toString(16)}::1`,
      Cookie: "session=secret-session",
      Origin: origin,
      ...headers
    },
    body: JSON.stringify(body)
  });
  return Object.assign(request, { cf: place ?? { country } });
}

test("a report is one point: its labels, the device as the request tells it, and nothing of the reader", async () => {
  const { env, points } = counting();
  const answer = await slowPressResponse(post({ ...report, email: "ada@example.com" }), env);
  expect(answer.status).toBe(204);
  expect(answer.headers.get("Cache-Control")).toContain("no-store");
  expect(points).toEqual([
    {
      indexes: ["press"],
      blobs: [
        "press",
        "collection",
        "start",
        "pointer",
        "card/button.like",
        "501-1000",
        "mobile",
        "Chrome 155",
        "Android",
        "US",
        "4",
        "8",
        "index.js hydrate module-script",
        "2-3",
        "<2"
      ],
      doubles: [1, 560, 440, 72, 48, 640, 3, 1, 1]
    }
  ]);
  expect(JSON.stringify(points)).not.toMatch(/2001:db8|secret-session|ada@/);
});

test("a device's memory and cores are left out of a count from a place whose law asks consent, or an unknown one", async () => {
  const places: [Place, boolean][] = [
    [{ country: "US" }, true],
    [{ country: "IN" }, true],
    [{ country: "BR" }, true],
    [{ country: "DE", isEUCountry: "1" }, false],
    [{ country: "GB" }, false],
    [{ country: "CH" }, false],
    [{ country: "RE" }, false],
    [{ country: "CA", regionCode: "QC" }, false],
    [{ country: "XX" }, false],
    [{}, false]
  ];
  for (const [place, kept] of places) {
    const { env, points } = counting();
    await slowPressResponse(post(report, { place }), env);
    const blobs = points.at(0)?.blobs ?? [];
    expect([blobs.at(10), blobs.at(11)], JSON.stringify(place)).toEqual(
      kept ? ["4", "8"] : ["", ""]
    );
  }
});

test("nothing is counted for another site, a program, a crawler, or a browser that asks not to be followed", async () => {
  const { env, points } = counting();
  for (const request of [
    post(report, { origin: "https://elsewhere.example" }),
    post(report, { headers: { "User-Agent": "curl/8.9" } }),
    post(report, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } }),
    post(report, { headers: { "User-Agent": `${PHONE} HeadlessChrome` } }),
    post(report, { headers: { "Sec-GPC": "1" } }),
    post(report, { headers: { DNT: "1" } }),
    post(report, { headers: { "Content-Type": "text/plain" } }),
    post({ ...report, phase: "late" }),
    post({ ...report, what: "x".repeat(2000) })
  ])
    expect((await slowPressResponse(request, env)).status).toBe(204);
  expect(points).toEqual([]);
  expect((await slowPressResponse(post(report), env)).status).toBe(204);
  expect(points).toHaveLength(1);
});

test("an address past its hour's reports is counted no more", async () => {
  const { env, points } = counting();
  const headers = { "CF-Connecting-IP": "2001:db8:5107:ffff::1" };
  for (let i = 0; i < 65; i++) await slowPressResponse(post(report, { headers }), env);
  // the 60 reports, and the refusals as the limiter counts them
  expect(points.filter(point => point.blobs[0] === "press")).toHaveLength(60);
  expect(points.filter(point => point.blobs[0] === "limit").map(point => point.blobs[1])).toEqual(
    Array(5).fill("slowPress")
  );
});

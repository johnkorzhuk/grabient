import { readJson, sameOrigin } from "@grabient/server/auth/http.ts";
import { consentRule, type Place } from "@grabient/server/consent.ts";
import type { Env } from "@grabient/server/env.ts";
import { clientAddress } from "@grabient/server/limits/address.ts";
import { checkLimits } from "@grabient/server/limits/check.ts";
import { countMeasured } from "@grabient/server/usage/count.ts";
import * as v from "valibot";
import { NO_STORE } from "../../lib/cache.ts";
import { PAGE_KINDS } from "../../lib/page-kind.ts";
import { automated, browserOf, deviceOf, systemOf } from "../visits/visits.ts";

/* The slowest press of a page's visit, as the page reports it once when it is hidden (app/slow-press.ts): POST
   /api/slow-press, always answered 204, counted as one `press` point in Analytics Engine and written nowhere else.
   Chrome's own measure of readers' phones says how long the site takes to answer a press (Interaction to Next Paint)
   and never which press, on which page, or what it waited for; this says those.

   The point holds the kind of page, whether the press came while the page was starting, just after a move to another
   page or later, whether it was a pointer's or a key's, what was pressed as the names the site's own code gives it,
   how long the answer took and the parts of that, the script of the longest frame it waited on, how many presses the
   visit held, and the device as the request and the browser tell it: its kind, the browser's name and major version,
   the system, the country, and its memory and its cores where the place's law asks no consent of a count (consent.ts:
   never from the EEA, the UK, Switzerland and the rest, nor from a place unknown). Nothing names the reader: no address, account, cookie or visitor's
   code, no page's address, and no words a page shows. Every field is one of a list, a number brought within bounds, or
   text in the shape the site's own code writes; a field of another shape is left out or told as `other`. The shape is
   all the Worker can check, so `what` and `script` can hold a sender's own words: whoever reads them shows them as
   text and trusts none of it. A browser that sends Global Privacy Control or Do Not Track is not counted, nor a
   program or a crawler (visits.ts). Each isolate takes at most 60 an hour from an address (a local limit, never asked
   of the Durable Object), and the site 30,000 a day: many addresses together can spend that day, after which nothing
   more is counted until it turns. */

export const PRESS_PHASES = ["start", "moved", "settled"] as const;

/** A press past this long is told as this long: a tab that slept through one says nothing of the site. */
const MS_MAX = 60_000;
/** Milliseconds as the browser tells an event's length: whole, to 8, and within bounds. */
const length = v.pipe(
  v.number(),
  v.finite(),
  v.transform(n => Math.min(MS_MAX, Math.max(0, Math.round(n / 8) * 8)))
);
const ms = v.fallback(length, 0);
const whole = (max: number) =>
  v.fallback(
    v.pipe(
      v.number(),
      v.finite(),
      v.transform(n => Math.min(max, Math.max(0, Math.round(n))))
    ),
    0
  );

/* What was pressed, as app/slow-press.ts writes it from names in the site's own code: the part of the page it stood in,
   its tag, its role or an input's type, its `data-part` and its class without the build's hash (card/button.like,
   input[search].field), or `gone` where the page had taken it away, or `page`. Text of any other shape is a program's,
   and is told as `other`; text of this shape may still be a sender's own words. */
const NAME = "[A-Za-z][\\w-]{0,23}";
const WHAT = new RegExp(
  `^(?:gone|page|(?:${NAME}/)?[a-z][a-z0-9-]{0,23}(?:\\[[a-z]{1,16}\\])?(?:#${NAME})?(?:\\.${NAME})?)$`
);
/* The script the longest frame spent most of its time in: one of the site's own files by its name without the build's
   hash, which the page takes off (app/slow-press.ts), then the function and what called it (index.js hydrate
   module-script), `page` for a script written in the document, whose address is never sent, or `other` for another
   origin's, an extension's. Kept as sent once it has that shape: a second cut would take a word off a file's own name
   (video-download.js). */
const SCRIPT =
  /^(?:other|page|[\w.-]{1,40}\.(?:m?js|tsx?)(?: [\w$.<>#-]{1,40})?(?: [a-z]+(?:-[a-z]+){0,2})?)$/;
/** The memory a browser tells of its device, in GB: it tells one of these and no more. */
const MEMORY = [0.25, 0.5, 1, 2, 4, 8, 16, 32];

const Report = v.object({
  /* a page by its kind, as a visit names it: the two counts are read side by side */
  page: v.fallback(v.picklist(PAGE_KINDS), "other"),
  phase: v.picklist(PRESS_PHASES),
  kind: v.picklist(["pointer", "keyboard"]),
  what: v.fallback(v.pipe(v.string(), v.maxLength(96), v.regex(WHAT)), "other"),
  /* how long the press took to be answered on screen, and its parts: the wait before its code began, the code, and
     the drawing after it */
  ms: length,
  delay: ms,
  processing: ms,
  presentation: ms,
  /** the presses the visit held, the pages moved to within the app, and the seconds into the visit the press came */
  count: whole(9999),
  moves: whole(999),
  since: whole(86_400),
  memory: v.fallback(v.picklist(MEMORY), 0),
  cores: whole(64),
  script: v.fallback(v.pipe(v.string(), v.maxLength(96), v.regex(SCRIPT)), ""),
  /** the longest frame the press waited on */
  frame: ms
});

type Band = readonly [under: number, name: string];
const band = (bands: readonly Band[], last: string) => (n: number) =>
  bands.find(([under]) => n < under)?.[1] ?? last;
/** How long the press took, in bands that break where Chrome's measure does: good to 200 ms, poor past 500. */
export const pressBand = band(
  [
    [101, "0-100"],
    [201, "101-200"],
    [351, "201-350"],
    [501, "351-500"],
    [1001, "501-1000"]
  ],
  "1001+"
);
const countBand = band(
  [
    [2, "1"],
    [4, "2-3"],
    [8, "4-7"],
    [16, "8-15"],
    [50, "16-49"]
  ],
  "50+"
);
const sinceBand = band(
  [
    [2, "<2"],
    [5, "2-4"],
    [10, "5-9"],
    [30, "10-29"],
    [120, "30-119"]
  ],
  "120+"
);

/** The report as it is counted, or null when it is none: its labels in the point's order, then its measures. */
export function slowPressOf(body: unknown) {
  const read = v.safeParse(Report, body);
  if (!read.success) return null;
  const r = read.output;
  const count = Math.max(1, r.count);
  return {
    page: r.page,
    phase: r.phase,
    kind: r.kind,
    what: r.what,
    worst: pressBand(r.ms),
    memory: r.memory ? String(r.memory) : "",
    cores: r.cores ? String(r.cores) : "",
    script: r.script,
    presses: countBand(count),
    since: sinceBand(r.since),
    measures: [r.ms, r.delay, r.processing, r.presentation, r.frame, count, r.moves, r.since]
  };
}

export async function slowPressResponse(request: Request, env: Env): Promise<Response> {
  const done = () => new Response(null, { status: 204, headers: NO_STORE });
  const headers = request.headers;
  if (!sameOrigin(request) || automated(request)) return done();
  if (headers.get("Sec-GPC") === "1" || headers.get("DNT") === "1") return done();
  const press = slowPressOf(await readJson(request, 1024));
  if (!press) return done();
  const address = clientAddress(request) ?? "local";
  /* a limiter that cannot answer counts nothing */
  const allowed = await checkLimits(env, [
    [`slow-press:${address}`, "slowPress"],
    ["slow-press", "slowPressDaily"]
  ]);
  if (!allowed?.success) return done();
  const agent = headers.get("User-Agent") ?? "";
  const cf = (request as { cf?: Place }).cf;
  /* the page reads the device only outside those places' time zones (app/slow-press.ts): this is the second guard */
  const device = consentRule(cf) === "none";
  countMeasured(
    env,
    "press",
    [
      press.page,
      press.phase,
      press.kind,
      press.what,
      press.worst,
      deviceOf(headers, agent),
      browserOf(agent),
      systemOf(agent),
      typeof cf?.country === "string" ? cf.country : "",
      device ? press.memory : "",
      device ? press.cores : "",
      press.script,
      press.presses,
      press.since
    ],
    press.measures
  );
  return done();
}

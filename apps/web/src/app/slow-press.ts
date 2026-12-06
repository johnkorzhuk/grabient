import { delocalizePath } from "@grabient/i18n";
import type { AnyRouter } from "@tanstack/solid-router";
import { adminAccount } from "../features/account/session.ts";
import { pageKind } from "../lib/page-kind.ts";

/* The slowest press of a page's visit, sent to the Worker once as the page is hidden (POST /api/slow-press), which
   counts it with no address, account or cookie. Chrome's measure of readers' phones says how long the site takes to
   answer a press (Interaction to Next Paint, good to 200 ms) and never which press: this says the page's kind, when
   in the visit it came, what was pressed, the parts of the wait and the script of the frame it waited on.

   A visit is the document's life, as Chrome's measure has it, and the pages moved to within the app are all in it. A
   press is every event the browser gives one interaction's number, and takes as long as the longest of them; the
   browser tells of those of 40 ms and more, and of the first whatever it took. Its parts are the wait before its code
   began, the code of every event of it that one frame answered, and the drawing after. What was pressed is told in
   names the site's own code gives it: its tag, its role or an input's type, its `data-part`, its class without the
   build's hash and the class of what it stands in. Never a word the page shows, a label, an id, an address or a
   value: those can be a reader's. The page is its kind (lib/page-kind.ts), and a script is its file's name without
   the build's hash.

   Nothing is sent of a visit with no press, with no connection, from an admin (whose pages hold tools no reader
   sees), from a browser a program drives (navigator.webdriver, as error-report.ts), or from one that asks not to be
   followed (Global Privacy Control, Do Not Track). Nothing is stored and nothing tells one visit from another. One
   visit sends once, at its first hiding after a press: a phone gives no later moment a page can count on, so presses
   after the reader comes back go untold. Installed before the app starts, so a press that waited on the start is
   told too. Browser only.

   The device's memory and cores are read only in a time zone outside the places whose law asks a reader's consent
   before a count reads the device (the server's consent.ts: the EEA, the UK, Switzerland and the rest), and the
   Worker leaves them out of a count from those places as well. */

/** How long after a move to another page a press is told as following it. */
const MOVED_MS = 3000;
/** The browser tells of presses this long and more, and of a visit's first whatever it took. */
const TOLD_MS = 40;
/** How long a pointer is held down at most for its release to be the press last noted. */
const HELD_MS = 5000;
/** The browser tells an event's length to 8 ms: two events shown this close were answered in one frame. */
const ROUNDED_MS = 8;
const FRAMES_KEPT = 20;
const MOVES_KEPT = 8;

/* The time zones of the places whose law asks consent before a count reads the device (consent.ts: the EEA and its
   outermost regions, the UK and the Crown Dependencies, Switzerland, the microstates, Turkey, China, Vietnam and
   Quebec). Every European, Atlantic and Arctic zone is in it, with a few places beyond those lists; Quebec shares
   Toronto's zone, so Ontario goes without the two as well. */
const ASKED_REGIONS = /^(?:Europe|Atlantic|Arctic|Etc)\//;
const ASKED_ZONES = new Set([
  "Africa/Ceuta",
  "Asia/Nicosia",
  "Asia/Famagusta",
  "Asia/Istanbul",
  "Asia/Shanghai",
  "Asia/Urumqi",
  "Asia/Chongqing",
  "Asia/Chungking",
  "Asia/Harbin",
  "Asia/Kashgar",
  "Asia/Ho_Chi_Minh",
  "Asia/Saigon",
  "Indian/Reunion",
  "Indian/Mayotte",
  "America/Guadeloupe",
  "America/Martinique",
  "America/Cayenne",
  "America/Marigot",
  "America/St_Barthelemy",
  "America/Toronto",
  "America/Montreal",
  "America/Nipigon",
  "America/Thunder_Bay",
  "America/Blanc-Sablon"
]);

/** Whether a device in this time zone may be read for its memory and cores: never in a zone of a place whose law asks
    consent, nor in one the browser names without a region (a bare UTC or GB) or not at all. */
export const readsDevice = (zone: string | undefined): boolean =>
  !!zone && zone.includes("/") && !ASKED_REGIONS.test(zone) && !ASKED_ZONES.has(zone);

function timeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** One event of a press as the browser tells it (PerformanceEventTiming), as far as a report reads it. */
export interface PressEntry {
  entryType?: string;
  name: string;
  startTime: number;
  duration: number;
  processingStart: number;
  processingEnd: number;
  interactionId?: number;
  target?: unknown;
}
/** A frame that took 50 ms and more (a Long Animation Frame) with the scripts that ran in it. */
export interface LongFrame {
  entryType?: string;
  startTime: number;
  duration: number;
  scripts?: readonly {
    duration: number;
    sourceURL?: string;
    sourceFunctionName?: string;
    invokerType?: string;
  }[];
}

interface Worst {
  id: number;
  at: number;
  ms: number;
  /** when the press's code began and ended, over every event of it answered in the one frame */
  began: number;
  ended: number;
  kind: "pointer" | "keyboard";
  what: string;
  page: string;
  phase: "start" | "moved" | "settled";
  /** the longest frame the press waited on */
  frame: LongFrame | null;
}

let watching = false;
let sent = false;
let worst: Worst | null = null;
/** the presses the browser told of, where it keeps no count of its own */
let told = 0;
const ids = new Set<number>();
/** when the app went live: a press begun before it waited on the page's start */
let liveAt = Number.POSITIVE_INFINITY;
/** the page the document opened on, and each page moved to since with when */
let opened = "";
let moved = 0;
const moves: { at: number; page: string }[] = [];
const frames: LongFrame[] = [];
/** the last thing pressed, for a press whose target the page took away before the browser told of it */
let pressed: { at: number; what: string } | null = null;
/** when the page was first on screen: a tab opened behind another starts later than its document */
let shownAt = 0;

/** The kind of page at an address's path and search, as a visit names it. */
const kindAt = (path: string, search: string) =>
  pageKind(delocalizePath(path).path, new URLSearchParams(search));
const here = () => kindAt(location.pathname, location.search);

/** A class as the site's code names it: the build writes `_card_15rx6_2` for a module's `card`. */
function className(element: Element): string {
  const first = (element.getAttribute("class") ?? "").trim().split(/\s+/)[0] ?? "";
  const name = /^_(.+)_[A-Za-z0-9]{5}_\d+$/.exec(first)?.[1] ?? first;
  return /^[A-Za-z][\w-]{0,23}$/.test(name) ? name : "";
}
const word = (value: string | null, shape: RegExp) => (value && shape.test(value) ? value : "");

const CONTROL = "button,a,input,select,textarea,summary,label,[role],[tabindex]";
/** What was pressed, in the site's own names: the control the press landed in, and the class of what it stands in
    (card/button.like, input[search].field); `page` where it was no element. */
export function whatOf(target: unknown): string {
  const hit = target as Element | null;
  if (typeof hit?.closest !== "function") return "page";
  const control = hit.closest(CONTROL) ?? hit;
  const tag = /^[a-z][a-z0-9-]{0,23}$/.test(control.localName) ? control.localName : "element";
  const role = word(
    control.getAttribute("role") ?? (tag === "input" ? control.getAttribute("type") : null),
    /^[a-z]{1,16}$/
  );
  const part = word(control.getAttribute("data-part"), /^[A-Za-z][\w-]{0,23}$/);
  const own = className(control);
  let within = "";
  for (let up = control.parentElement; up && !within; up = up.parentElement) {
    const name = className(up);
    if (name !== own) within = name;
  }
  return `${within && `${within}/`}${tag}${role && `[${role}]`}${part && `#${part}`}${own && `.${own}`}`;
}

/** The script a frame spent the longest in: one of the site's own files by its name without the build's hash, then
    the function and what called it; `page` for one written in the document, whose address is never told; `other` for
    another origin's, an extension's. */
export function scriptOf(frame: LongFrame | null): string {
  let top: NonNullable<LongFrame["scripts"]>[number] | undefined;
  for (const script of frame?.scripts ?? [])
    if (!top || script.duration > top.duration) top = script;
  if (!top?.sourceURL) return "";
  try {
    const url = new URL(top.sourceURL, location.href);
    if (url.origin !== location.origin) return "other";
    const file = /[\w.-]{1,40}\.(?:m?js|tsx?)$/.exec(url.pathname)?.[0];
    if (!file) return "page";
    const called = word(top.sourceFunctionName ?? null, /^[\w$.<>#-]{1,40}$/);
    const by = word(top.invokerType ?? null, /^[a-z]+(?:-[a-z]+){0,2}$/);
    return [file.replace(/-[\w-]{8}(?=\.m?js$)/, ""), called, by].filter(Boolean).join(" ");
  } catch {
    return "";
  }
}

const waitedOn = (frame: LongFrame, press: Worst) =>
  frame.startTime < press.at + press.ms && frame.startTime + frame.duration > press.at;

function takeFrame(frame: LongFrame) {
  frames.push(frame);
  if (frames.length > FRAMES_KEPT) frames.shift();
  if (worst && waitedOn(frame, worst) && frame.duration > (worst.frame?.duration ?? 0))
    worst.frame = frame;
}

function takePress(entry: PressEntry) {
  const id = entry.interactionId;
  if (!id) return;
  if (!ids.has(id)) {
    told++;
    ids.add(id);
    // a press's events are told within a frame or two of each other: the latest few numbers tell a new one apart
    if (ids.size > 40) ids.delete(ids.values().next().value!);
  }
  const at = entry.startTime;
  /* the events of one press answered in one frame share its code: a pointer's release and the click it makes are told
     apart, the click's code after the release's */
  const same =
    worst?.id === id && Math.abs(worst.at + worst.ms - at - entry.duration) <= ROUNDED_MS
      ? worst
      : null;
  if (same && entry.duration <= same.ms) {
    same.began = Math.min(same.began, entry.processingStart);
    same.ended = Math.max(same.ended, entry.processingEnd);
    return;
  }
  if (worst && entry.duration <= worst.ms) return;
  let from: (typeof moves)[number] | undefined;
  for (const move of moves) if (move.at <= at) from = move;
  const last = pressed && pressed.at <= at + 1 && at - pressed.at < HELD_MS ? pressed.what : "gone";
  const press: Worst = {
    id,
    at,
    ms: entry.duration,
    began: Math.min(entry.processingStart, same?.began ?? entry.processingStart),
    ended: Math.max(entry.processingEnd, same?.ended ?? 0),
    kind: entry.name.startsWith("key") ? "keyboard" : "pointer",
    what: entry.target ? whatOf(entry.target) : last,
    page: from?.page ?? opened,
    phase: at < liveAt ? "start" : from && at - from.at < MOVED_MS ? "moved" : "settled",
    frame: null
  };
  for (const frame of frames)
    if (waitedOn(frame, press) && frame.duration > (press.frame?.duration ?? 0))
      press.frame = frame;
  worst = press;
}

function take(entries: PerformanceEntryList) {
  for (const entry of entries as unknown as readonly (PressEntry | LongFrame)[]) {
    if (entry.entryType === "long-animation-frame") takeFrame(entry as LongFrame);
    else takePress(entry as PressEntry);
  }
}

/** The app is live: a press begun before now waited on the page's start. */
export function pressesLive(): void {
  if (watching && liveAt === Number.POSITIVE_INFINITY) liveAt = performance.now();
}

/** An address as the router's history tells it. */
type Address = { pathname: string; search: string };

/** The reader moved to another page within the app: the one at `to`. */
export function pressesMoved(to: Address): void {
  if (!watching || sent) return;
  moved++;
  moves.push({ at: performance.now(), page: kindAt(to.pathname, to.search) });
  if (moves.length > MOVES_KEPT) moves.shift();
}

/** Has the presses know of every move the router makes to another page: a page pushed, or reached by Back or Forward.
    An address rewritten in place, as the editor's is with each change, is no move. The page is the one the history
    tells of, never `location`'s: a push tells its subscribers before the browser's address changes (@tanstack/history
    writes it a moment later), so `location` still holds the page the reader left. */
export function pressesThrough(router: AnyRouter): void {
  router.history.subscribe(
    ({ location: to, action }: { location: Address; action: { type: string } }) => {
      if (action.type !== "REPLACE") pressesMoved(to);
    }
  );
}

/** What a visit sends: the slowest press, or null where the visit held none. */
function report(memory: unknown, cores: unknown) {
  if (!worst) return null;
  const counted = (performance as { interactionCount?: number }).interactionCount;
  return {
    page: worst.page,
    phase: worst.phase,
    kind: worst.kind,
    what: worst.what,
    ms: Math.round(worst.ms),
    /* the wait before the press's code began, the code, and the drawing after it */
    delay: Math.round(worst.began - worst.at),
    processing: Math.round(worst.ended - worst.began),
    presentation: Math.round(Math.max(0, worst.at + worst.ms - worst.ended)),
    count: Math.max(told, counted ?? 0),
    moves: moved,
    since: Math.max(0, Math.round((worst.at - shownAt) / 1000)),
    memory,
    cores,
    script: scriptOf(worst.frame),
    frame: Math.round(worst.frame?.duration ?? 0)
  };
}

export function installSlowPress(): void {
  const asks = navigator as Navigator & {
    globalPrivacyControl?: boolean;
    deviceMemory?: number;
  };
  if (
    watching ||
    navigator.webdriver ||
    asks.globalPrivacyControl ||
    navigator.doNotTrack === "1" ||
    typeof PerformanceObserver !== "function" ||
    !PerformanceObserver.supportedEntryTypes?.includes("event")
  )
    return;
  watching = true;
  opened = here();
  const observer = new PerformanceObserver(list => take(list.getEntries()));
  // TypeScript's DOM types have no durationThreshold yet
  const events = { type: "event", buffered: true, durationThreshold: TOLD_MS };
  observer.observe(events);
  observer.observe({ type: "first-input", buffered: true });
  if (PerformanceObserver.supportedEntryTypes.includes("long-animation-frame"))
    observer.observe({ type: "long-animation-frame", buffered: true });

  const note = (event: Event) => {
    pressed = { at: event.timeStamp, what: whatOf(event.target) };
  };
  const listening = { capture: true, passive: true };
  addEventListener("pointerdown", note, listening);
  addEventListener("keydown", note, listening);

  const hidden = () => document.visibilityState === "hidden";
  if (hidden()) shownAt = -1;
  const send = () => {
    if (sent) return;
    take(observer.takeRecords());
    const device = readsDevice(timeZone());
    const body = report(
      device ? asks.deviceMemory : undefined,
      device ? navigator.hardwareConcurrency : undefined
    );
    if (!body || navigator.onLine === false || adminAccount()) return;
    sent = true;
    observer.disconnect();
    removeEventListener("pointerdown", note, listening);
    removeEventListener("keydown", note, listening);
    try {
      fetch("/api/slow-press", {
        method: "POST",
        keepalive: true,
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }).catch(() => {});
    } catch {
      /* a count never adds an error of its own */
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (hidden()) send();
    else if (shownAt < 0) shownAt = performance.now();
  });
  addEventListener("pagehide", send);
}

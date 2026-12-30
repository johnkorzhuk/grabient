import { beforeEach, describe, expect, test, vi } from "vitest";
import { AS_SAVED, readListView } from "../list/appearance.ts";
import type { Live } from "./page.tsx";

/* What the pages this tab keeps answer: the rule of reading.ts's head note. */

vi.mock("@tanstack/solid-router", () => ({ redirect: (to: object) => ({ redirect: to }) }));

/** Every address asked of the server, in turn. */
const asked: string[] = [];
let refused = false;
/** A document as reading.ts reads one, an element nothing is found in. */
const nothing = { querySelector: () => null, querySelectorAll: () => [] };
vi.stubGlobal("location", { origin: "https://grabient.test" });
vi.stubGlobal("document", { ...nothing, adoptNode: () => {}, head: nothing });
vi.stubGlobal(
  "DOMParser",
  class {
    parseFromString = () => ({
      title: "",
      head: nothing,
      getElementById: () => ({ parentElement: { ...nothing } })
    });
  }
);
vi.stubGlobal("fetch", async (address: string) => {
  asked.push(address);
  return refused ? new Response("", { status: 503 }) : new Response("<main>");
});

const MINUTE = 60_000;
type Reading = typeof import("./reading.ts");
let reading: Reading;
beforeEach(async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 30) });
  asked.length = 0;
  refused = false;
  vi.resetModules();
  reading = await import("./reading.ts");
});
/** A page asked for at an address, by a press that made `entry` in the history or, with none, ahead of one. */
const read = (place: string, entry = "", query = "") =>
  reading.readPage({
    place,
    address: place + query,
    view: query ? readListView(Object.fromEntries(new URLSearchParams(query))) : AS_SAVED,
    entry
  });
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

test("an entry of the history has the page it was left with, however old and whatever was read at its address since", async () => {
  const left = await read("/palettes/rising", "one");
  await read("/palettes", "two");
  later(45 * MINUTE);
  // read ahead by a pointer, then pressed for
  const ahead = await read("/palettes/rising");
  expect(ahead).not.toBe(left);
  expect(await read("/palettes/rising", "three")).toBe(ahead);
  expect(asked).toEqual(["/palettes/rising", "/palettes", "/palettes/rising"]);
  expect(await read("/palettes/rising", "one")).toBe(left);
  expect(await read("/palettes/rising", "three")).toBe(ahead);
  expect(reading.keptIn("/palettes/rising", "one")).toBe(left);
  expect(reading.keptIn("/palettes", "one")).toBeNull();
  expect(asked).toHaveLength(3);
});

test("a press takes a page while it is fresh: five minutes, and Rising's lists ten seconds", async () => {
  const list = await read("/palettes", "one");
  const rising = await read("/collections/rising?q=blue", "two");
  const collection = await read("/ocean-gradients/rising", "three");
  later(9_000);
  expect(await read("/collections/rising?q=blue", "four")).toBe(rising);
  later(2_000);
  expect(await read("/collections/rising?q=blue", "five")).not.toBe(rising);
  later(4 * MINUTE);
  expect(await read("/palettes", "six")).toBe(list);
  // a collection's own Rising is no list of what moved lately
  expect(await read("/ocean-gradients/rising", "seven")).toBe(collection);
  later(MINUTE);
  expect(await read("/palettes", "eight")).not.toBe(list);
});

test("a list playing an effect is another page than the same playing none, unless its own components draw it", async () => {
  const plain = await read("/palettes", "one");
  expect(await read("/palettes", "two", "?style=radialGradient&soft=40")).toBe(plain);
  const silk = await read("/palettes", "three", "?style=silk");
  expect(silk).not.toBe(plain);
  expect(await read("/palettes", "four", "?style=silk")).toBe(silk);
  expect(await read("/palettes", "five", "?style=silk&angle=30")).not.toBe(silk);
  plain.live = {} as Live;
  expect(await read("/palettes", "six", "?style=blob")).toBe(plain);
});

test("the page on screen answers for its address in every view it is set in, and for each entry it stands in", async () => {
  const page = await read("/ocean-gradients", "one");
  reading.stand(page, "/ocean-gradients", "one");
  expect(reading.standsAt("/ocean-gradients")).toBe(true);
  // set in another view in place, which makes the entry anew
  expect(await read("/ocean-gradients", "two", "?style=silk")).toBe(page);
  // the address a press leads to is there before its page is, which is not this one
  reading.stand(page, "/palettes", "three");
  expect(reading.keptIn("/palettes", "three")).toBeNull();
  reading.leave(page);
  expect(reading.standsAt("/ocean-gradients")).toBe(false);
  expect(await read("/ocean-gradients", "four", "?style=silk")).not.toBe(page);
  expect(await read("/ocean-gradients", "two", "?style=silk")).toBe(page);
});

test("with no connection a page answers however old it is", async () => {
  const page = await read("/palettes/rising", "one");
  later(45 * MINUTE);
  const from = { place: "/palettes/rising", address: "/palettes/rising", view: AS_SAVED };
  expect(await reading.readPage({ ...from, entry: "two", offline: true })).toBe(page);
  expect(asked).toHaveLength(1);
});

test("a page on its way is asked for once, and one that did not come is asked for again", async () => {
  const ahead = read("/palettes");
  expect(await read("/palettes", "one")).toBe(await ahead);
  expect(asked).toEqual(["/palettes"]);
  refused = true;
  await expect(read("/collections", "two")).rejects.toThrow();
  refused = false;
  await read("/collections", "two");
  expect(asked).toEqual(["/palettes", "/collections", "/collections"]);
});

describe("twelve pages are kept", () => {
  test("the one used longest ago goes first", async () => {
    for (let at = 0; at < 12; at++) await read(`/page-${at}`, `entry ${at}`);
    // gone back to
    await read("/page-0", "entry 0");
    await read("/page-12", "entry 12");
    asked.length = 0;
    await read("/page-0", "entry 0");
    await read("/page-2", "entry 2");
    expect(asked).toEqual([]);
    await read("/page-1", "entry 1");
    expect(asked).toEqual(["/page-1"]);
  });

  test("and those read ahead of a press before any a reader can go back to", async () => {
    for (let at = 0; at < 11; at++) await read(`/page-${at}`, `entry ${at}`);
    for (let at = 0; at < 20; at++) await read(`/ahead-${at}`);
    asked.length = 0;
    for (let at = 0; at < 11; at++) await read(`/page-${at}`, `entry ${at}`);
    expect(asked).toEqual([]);
    // the last of them is there for its press
    await read("/ahead-19", "entry 11");
    expect(asked).toEqual([]);
  });
});

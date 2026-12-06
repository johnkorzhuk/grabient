import { msg } from "@grabient/i18n";
import { QueryObserver } from "@tanstack/solid-query";
import { describe, expect, test } from "vitest";
import { attempt, createQueryClient, freshFor } from "./query.ts";

/* What a page shows of a read that failed, and how long an answer stays fresh. */

const FALLBACK = msg("Couldn't load collections.");
const failing = (reason: unknown) => () => Promise.reject(reason);

describe("a read that fails", () => {
  test("says the page's own words when it never reached the server, never the browser's", async () => {
    const network = await attempt(failing(new TypeError("Failed to fetch")), undefined, FALLBACK);
    const timeout = await attempt(
      failing(new DOMException("signal timed out", "TimeoutError")),
      undefined,
      FALLBACK
    );
    const silent = await attempt(failing(new Error()), undefined, FALLBACK);
    expect([network, timeout, silent]).toEqual(
      Array(3).fill({ failed: "Couldn't load collections." })
    );
  });
  test("says the server's words when it refused", async () => {
    expect(await attempt(failing(new Error("Too many requests.")), undefined, FALLBACK)).toEqual({
      failed: "Too many requests."
    });
  });
  test("its reader let go of is no failure", async () => {
    const left = new AbortController();
    left.abort();
    await expect(attempt(failing(new TypeError("aborted")), left.signal, FALLBACK)).rejects.toThrow(
      "aborted"
    );
  });
});

describe("freshness", () => {
  const at = 1_000_000;
  const held = (data: unknown) => ({ state: { data, dataUpdatedAt: at } });
  test("counts from the database read that made the answer", () => {
    expect(freshFor(60_000)(held({ fetchedAt: at - 20_000 }))).toBe(40_000);
  });
  test("is none for a failure, an answer cut short or read in part, or a list's summary", () => {
    const stale = [
      { failed: "x" },
      { fetchedAt: at, limited: true },
      { fetchedAt: at, unkept: true },
      { fetchedAt: at, provisional: true }
    ];
    expect(stale.map(data => freshFor(60_000)(held(data)))).toEqual([0, 0, 0, 0]);
  });
});

describe("an answer as a page mounts its query", () => {
  /* How often an answer the cache already holds is read again as a page mounts its query, under the client's own
     defaults. The server's page hands an answer over stamped with the server's clock: `ahead` is how far that stamp
     stands past the browser's own, as it does for a browser whose clock runs slow. (That a page drawn by the server
     goes this way was seen in a browser with its clock shifted, not here.) */
  const readsAtStart = async (data: unknown, ahead: number) => {
    const client = createQueryClient();
    const queryKey = ["answer", Math.random()];
    client.setQueryData(queryKey, data, { updatedAt: Date.now() + ahead });
    let reads = 0;
    const observer = new QueryObserver(client, {
      queryKey,
      queryFn: async () => {
        reads++;
        return { fetchedAt: Date.now() };
      },
      staleTime: freshFor(300_000)
    });
    const leave = observer.subscribe(() => {});
    await new Promise(done => setTimeout(done, 0));
    leave();
    client.clear();
    return reads;
  };
  test("is read again when it is never fresh, whether its stamp stands ahead of the reader's clock or behind", async () => {
    const never = [
      { failed: "x" },
      { fetchedAt: 1, limited: true },
      { fetchedAt: 1, unkept: true },
      { fetchedAt: 1, provisional: true }
    ];
    for (const data of never)
      for (const ahead of [60_000, 2000, 0, -60_000])
        expect(await readsAtStart(data, ahead), `${JSON.stringify(data)} ${ahead}`).toBe(1);
  });
  test("is left alone while fresh, and read again once stale", async () => {
    expect(await readsAtStart({ fetchedAt: Date.now() }, 0)).toBe(0);
    expect(await readsAtStart({ fetchedAt: Date.now() - 600_000 }, -600_000)).toBe(1);
  });
});

import { msg, t } from "@grabient/i18n";
import { QueryClient } from "@tanstack/solid-query";
import * as v from "valibot";

/* One QueryClient per request on the server and one per tab in the browser (router.tsx). The server's cache rides to
   the browser inside the document, so the first render reads what the server read and fetches nothing. */
export const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // a failed read shows its error and Retry at once
        retry: false,
        /* a read is made with no connection too: it fails at once and the page says why, or the account's copy
           answers it. One held until the connection returns would hold its page as long. */
        networkMode: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        // what the server read is fresh when the page starts; each query says how long it stays so
        staleTime: 60_000,
        /* an answer that is never fresh is read again as its page starts, whatever the clocks say. Its stale time of
           zero counts from the server's clock: a browser whose own ran behind it took the answer for fresh and never
           asked again, so a search the server was refused stayed refused on the page (6 Dec 2026, a clock two
           seconds slow). */
        refetchOnMount: query => (neverFresh(query.state.data) ? "always" : true),
        // a page left behind is kept half an hour, so Back shows it as it was
        gcTime: 30 * 60_000
      }
    }
  });

/** A read a page waits on ends as a failure after this long: a browser's fetch has no end of its own. */
export const READ_TIMEOUT = 15_000;
/* when the reads made now end as failures, where a reader has waited for one before them, and the least each has: the
   page's own code may have been slow to come between the two */
let end = 0;
const LEAST = 5000;
const readLimit = () => AbortSignal.timeout(end ? Math.max(end - Date.now(), LEAST) : READ_TIMEOUT);

/** Makes the reads of a page whose document was asked for at `since` and did not come: they end when it would have, so a
    reader whose connection stands still is told as soon as by one read. */
export async function readSince<T>(since: number, read: () => Promise<T>): Promise<T> {
  end = since + READ_TIMEOUT;
  try {
    return await read();
  } finally {
    end = 0;
  }
}

/** A public read whose refusals are answers too: a search an allowance cut short (429) or one without its files (503)
    is sent as the route's body, which the page shows. Anything else fails with the server's words, translated, or with
    none where it said nothing a reader can read. */
export async function readAnswer<S extends v.GenericSchema>(
  path: string,
  schema: S,
  signal: AbortSignal
): Promise<v.InferOutput<S>> {
  const response = await fetch(path, {
    signal: AbortSignal.any([signal, readLimit()])
  });
  const body: unknown = await response.json().catch(() => null);
  const answer = v.safeParse(schema, body);
  if (answer.success && [200, 429, 503].includes(response.status)) return answer.output;
  const error = (body as { error?: unknown } | null)?.error;
  throw new Error(typeof error === "string" ? t(error) : "");
}

/** Why the server refused an answer that is no JSON (a page, a part of one), as its JSON says it: too many asks for now.
    Any other refusal says nothing a reader can read. */
export const refusal = (response: Response): Error =>
  new Error(response.status === 429 ? t("Too many requests. Try again later.") : "");

/** What a page shows for a failed read or write: the server's own words, or for a request that never reached the
    server, or the browser's own refusal, the page's fallback in the reader's language, not the browser's English. */
export const shownError = (reason: unknown, fallback: string): string =>
  reason instanceof TypeError ||
  (typeof DOMException !== "undefined" && reason instanceof DOMException) ||
  !(reason instanceof Error) ||
  !reason.message
    ? t(fallback)
    : reason.message;

/* A list's or a page's read that fails resolves to `{ failed }`, the reason in the reader's language, so the page keeps
   what it showed beside the reason and its Retry. Freshness counts from the database read (`fetchedAt`), never from the
   moment an answer reached the browser. */

/** A read that failed: why, in the reader's language, and on the server the status the page answers with. */
export type Failed = { failed: string; status?: number };
/** Whether a read failed. */
export const failed = (data: unknown): data is Failed =>
  typeof data === "object" && data !== null && "failed" in data;

/** What an answer says of its own keeping. */
type Kept = { fetchedAt?: number; limited?: boolean; unkept?: boolean; provisional?: boolean };

/** An answer that is never fresh: a failure, one an allowance cut short or whose words were read in part, or a list's
    summary shown while the whole is read. */
export const neverFresh = (data: unknown): boolean =>
  failed(data) ||
  !!((data as Kept)?.limited || (data as Kept)?.unkept || (data as Kept)?.provisional);

/** Fresh for `ttl` from the database read that made the answer, and an answer that is never fresh for none. */
export const freshFor =
  (ttl: number) =>
  (query: { state: { data?: unknown; dataUpdatedAt: number } }): number => {
    const data = query.state.data as Kept | undefined;
    if (!data || neverFresh(data)) return 0;
    const at = query.state.dataUpdatedAt;
    return Math.max(0, ttl - (at - Math.min(data.fetchedAt ?? at, at)));
  };

/** A read in the browser, its failure as a value: the server's own words, or `fallback` for a read that never reached
    it. A read its last reader let go of is no failure. */
export async function attempt<T>(
  read: () => Promise<T>,
  signal: AbortSignal | undefined,
  fallback: string
): Promise<T | Failed> {
  try {
    return await read();
  } catch (error) {
    if (signal?.aborted) throw error;
    return { failed: shownError(error, fallback) };
  }
}

/** The browser's side of a public read: a GET of the API route that answers it, checked against the schema the server
    answers with. A failure carries the server's own message, translated. */
export async function getJson<S extends v.GenericSchema>(
  path: string,
  schema: S,
  signal?: AbortSignal
): Promise<v.InferOutput<S>> {
  const timeout = readLimit();
  const response = await fetch(path, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as { error?: unknown } | null)?.error;
    throw new Error(t(typeof error === "string" ? error : msg("Something went wrong. Try again.")));
  }
  return v.parse(schema, body);
}

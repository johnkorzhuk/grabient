import type { Env } from "../env.ts";

/* Counts of the site's own work, for the people who run it, in Workers Analytics Engine. Each is one data point written
   without waiting, and none names a person: no address, account or cookie. A visit's visitor is a code made with a key
   that is deleted when its day ends, so past its day it leads to no address (apps/web/src/server/visits/visits.ts). A
   deploy without the USAGE binding (a Preview) counts nothing. The first blob is the event, the rest say what
   happened:
     mcp           server (account, admin, or open: nobody signed in), tool (or connect, for an open app's;
                   unknown-tool for a name the server has no tool of, never the name sent), outcome (ok, refused,
                   failed, unknown; for open also sign-in, limited, uncounted), address, the app's name; or challenge
     oauth         step, what, outcome, client
     limit         the limit that refused, then site (a ceiling for the whole site) or client (an address or account)
     legacy        how an old palette address resolved, reader or crawler
     image         what was asked for, what answered (cache, drawn, refused, failed)
     client-error  the kind of page, the browser
     script-load   the kind of page, the browser: a script the browser could not load, which the alert never weighs
     file          the format fetched, who asked (site, other, none), reader or crawler
     failure       an answer of 500 or more that no flag refused: its status, the kind of address (page, api/<name>,
                   mcp or file)
     visit         what (landing, load, framed, use, search), page, language, country, device, browser, system, network,
                   signals, referrer, source, medium, campaign, visitor: a page a browser loaded, or a palette used or
                   a search made on one, under its visitor's code as its index
     render        what (page, data), lane (anyone, verified, signed-in, http3, preview), answer (drawn, watch,
                   stand-in, unmetered), the kind of page or of data: work no cache held, as the site's ceilings met it
                   (apps/web/src/server/ceiling.ts), one answer in twenty, weighted 20 in its double
     press         the slowest press of a page's visit (apps/web/src/server/slow-press): page, phase (start, moved,
                   settled), kind (pointer, keyboard), what was pressed, how long it took as a band, device, browser,
                   system, country, memory, cores, the script of the longest frame it waited on, and how many presses
                   the visit held and how far into it the slowest came, as bands. Its measures follow the count
                   (double2 on): the press's milliseconds, its wait, its work and its drawing, the frame's, the
                   presses, the pages moved to within the app, and the seconds into the visit
   Each point rides on a request that is already limited, so the counts need no limit of their own. */

export type UsageEvent =
  | "mcp"
  | "oauth"
  | "limit"
  | "legacy"
  | "image"
  | "client-error"
  | "script-load"
  | "file"
  | "failure"
  | "visit"
  | "press"
  | "ga4"
  | "render";

const BLOB_MAX = 96;

export function countUsage(env: Pick<Env, "USAGE">, event: UsageEvent, ...labels: string[]): void {
  countUsageUnder(env, event, event, ...labels);
}

/** A point under an index of its own rather than its event's. Analytics Engine samples each index apart, so a visit
    under its visitor's code keeps every reader's points whole while one browser that asks thousands of times is
    sampled. */
export function countUsageUnder(
  env: Pick<Env, "USAGE">,
  index: string,
  event: UsageEvent,
  ...labels: string[]
): void {
  write(env, index, event, labels, []);
}

/** A point that carries measures beside its count: they follow the count as double2 on, for a reader to sum, average
    or take a share of. The count stays double1, as every reader sums it. */
export function countMeasured(
  env: Pick<Env, "USAGE">,
  event: UsageEvent,
  labels: readonly string[],
  measures: readonly number[]
): void {
  write(env, event, event, labels, measures);
}

function write(
  env: Pick<Env, "USAGE">,
  index: string,
  event: UsageEvent,
  labels: readonly string[],
  measures: readonly number[]
): void {
  try {
    env.USAGE?.writeDataPoint({
      indexes: [index.slice(0, BLOB_MAX)],
      blobs: [event, ...labels.map(label => label.slice(0, BLOB_MAX))],
      doubles: [1, ...measures]
    });
  } catch {
    // Counting never fails a request.
  }
}

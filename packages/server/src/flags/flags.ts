import { all, replica, run } from "../db/d1.ts";
import type { Env } from "../env.ts";
import { joined } from "../shared-work.ts";
import { FLAG_NAMES, type FlagName, STARTS_OFF } from "./names.ts";

/* The flags admins changed are rows of k_flags; a row exists only for a flag that was changed, and no row means the
   flag as it starts: on, or off for one that waits for an admin to turn it on (STARTS_OFF). Once an isolate has read
   them it reads them again at most every half minute, one query of a few rows, so a change reaches every isolate
   within about that. The read goes to a replica near the reader, whose page waits for it; an isolate that wrote a flag
   reads the primary from then on, since a replica could hand it its own change back undone. When the table cannot be
   read an isolate keeps what it read last, and one that never read it keeps each flag as it starts: a database outage
   never turns a feature off, nor on one that waits for an admin. A read answers the request that began it alone
   (shared-work.ts): while one is out, another request keeps what the isolate read last. In an isolate that has not
   read them yet, whoever asks while the first read is out waits for it beside a timer of its own: a page asks three
   times before it is drawn. */

const READ_EVERY_MS = 30_000;
// A read that has not come back in this time (its request was cancelled) no longer holds the isolate to what it read.
const READ_OUT_MS = 10_000;
/** How long a request waits for the isolate's first read where another began it: far past the usual time of one. */
const JOIN_WAIT = 1000;

interface Known {
  /** when the last read ended, 0 before any */
  at: number;
  off: Set<string>;
  writes: number;
  /** when the read that is out began, whichever request began it */
  asked?: number;
  /** that read, while the isolate has read none */
  first?: Promise<void>;
  /** when the read begun behind a request's answer began (flagOffKnown), which no request's own read waits for */
  behind?: number;
}

// By database binding: an isolate keeps its bindings from request to request.
const known = new WeakMap<D1Database, Known>();

function knownOf(db: D1Database): Known {
  let flags = known.get(db);
  if (!flags) {
    flags = { at: 0, off: new Set(STARTS_OFF), writes: 0 };
    known.set(db, flags);
  }
  return flags;
}

/* the flags off: each a row turned off, and each that starts off with no row that turned it on */
function offOf(rows: readonly { name: string; enabled: number }[]): Set<string> {
  const on = new Set(rows.filter(row => row.enabled !== 0).map(row => row.name));
  return new Set([
    ...rows.filter(row => row.enabled === 0).map(row => row.name),
    ...STARTS_OFF.filter(name => !on.has(name))
  ]);
}

const out = (began: number | undefined, now: number) =>
  began !== undefined && now - began < READ_OUT_MS;

async function readFlags(env: Pick<Env, "DB">, flags: Known): Promise<void> {
  const writes = flags.writes;
  try {
    const rows = await all<{ name: string; enabled: number }>(
      writes ? env.DB : replica(env),
      "SELECT name, enabled FROM k_flags"
    );
    // A change this isolate made while the read was out is newer than what the read saw.
    if (flags.writes === writes) flags.off = offOf(rows);
  } catch {
    // the isolate keeps what it read last
  } finally {
    flags.at = Date.now();
  }
}

/* a request's own read, beside which another makes none while the isolate holds what it read last */
async function askFlags(env: Pick<Env, "DB">, flags: Known): Promise<void> {
  flags.asked = Date.now();
  try {
    await readFlags(env, flags);
  } finally {
    flags.asked = undefined;
  }
}

async function offFlags(env: Pick<Env, "DB">): Promise<ReadonlySet<string>> {
  const flags = knownOf(env.DB);
  const now = Date.now();
  if (now - flags.at < READ_EVERY_MS) return flags.off;
  if (flags.at > 0 && out(flags.asked, now)) return flags.off;
  if (flags.at > 0) await askFlags(env, flags);
  else if (flags.first) await joined(flags.first, () => askFlags(env, flags), JOIN_WAIT);
  else {
    const first = askFlags(env, flags).finally(() => {
      if (flags.first === first) flags.first = undefined;
    });
    flags.first = first;
    await first;
  }
  return flags.off;
}

/** Whether an admin has turned this feature off for the whole site, on its own or with `all`. */
export async function flagOff(env: Pick<Env, "DB">, name: FlagName): Promise<boolean> {
  const off = await offFlags(env);
  return off.has(name) || off.has("all");
}

/** Whether an admin has turned this feature off, as this isolate read the flags last, with no wait: a copy past its
    half minute is read again behind the request, one read at a time, which `keep` holds open. That read leaves a
    request's own `flagOff` to read the flags itself, as it does without it. An isolate that has not read them yet takes
    each flag as it starts. */
export function flagOffKnown(
  env: Pick<Env, "DB">,
  name: FlagName,
  keep: (work: Promise<unknown>) => void
): boolean {
  const flags = knownOf(env.DB);
  const now = Date.now();
  if (now - flags.at >= READ_EVERY_MS && !out(flags.asked, now) && !out(flags.behind, now)) {
    flags.behind = now;
    keep(
      readFlags(env, flags).finally(() => {
        flags.behind = undefined;
      })
    );
  }
  return flags.off.has(name) || flags.off.has("all");
}

/** Whether a feature is off right now, read from the database past the isolate's half-minute copy: for work that must
    stop the moment an admin turns its feature off. A read that fails throws, so the caller stops as for off. */
export async function flagOffNow(env: Pick<Env, "DB">, name: FlagName): Promise<boolean> {
  const off = offOf(
    await all<{ name: string; enabled: number }>(env.DB, "SELECT name, enabled FROM k_flags")
  );
  return off.has(name) || off.has("all");
}

/** The header of an answer refused because an admin turned its feature off, naming the flag. The refusal is on
    purpose, so the Worker's pipeline counts no failure for it. */
export const PAUSED = "X-Grabient-Paused";

/** The headers of an answer refused while an admin has `name` off. */
export const pausedBy = (name: FlagName) => ({ [PAUSED]: name });

export interface FlagState {
  name: FlagName;
  on: boolean;
  updatedAt: number | null;
  /** The username, else the name, of the admin who changed it last. */
  updatedBy: string | null;
}

/** Every flag, in the order Settings lists them, with who changed it last: read from the primary, so an admin sees
    their own change. */
export async function listFlags(env: Pick<Env, "DB">): Promise<FlagState[]> {
  const rows = await all<{ name: string; enabled: number; updated_at: number; who: string | null }>(
    env.DB,
    `SELECT f.name, f.enabled, f.updated_at, COALESCE(u.username, u.name) AS who
     FROM k_flags f LEFT JOIN auth_user u ON u.id = f.updated_by`
  );
  const byName = new Map(rows.map(row => [row.name, row]));
  return FLAG_NAMES.map(name => {
    const row = byName.get(name);
    return {
      name,
      on: row ? row.enabled !== 0 : !STARTS_OFF.includes(name),
      updatedAt: row?.updated_at ?? null,
      updatedBy: row?.who ?? null
    };
  });
}

/** Turns a flag on or off for the whole site, as the admin `userId`: the caller has checked the role. This isolate
    sees the change at once, the others within half a minute. */
export async function setFlag(
  env: Pick<Env, "DB">,
  name: FlagName,
  on: boolean,
  userId: string
): Promise<void> {
  await run(
    env.DB,
    `INSERT INTO k_flags (name, enabled, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (name) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`,
    name,
    on ? 1 : 0,
    Date.now(),
    userId
  );
  const flags = knownOf(env.DB);
  flags.writes++;
  if (on) flags.off.delete(name);
  else flags.off.add(name);
}

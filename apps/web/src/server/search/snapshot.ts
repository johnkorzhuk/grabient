/* The snapshot an isolate answers from: the copy that shipped with the deploy (public/search/snapshot.bin), or the newer
   one the schedule built into R2 (sync.ts). The first search of an isolate reads both; after that the store is asked at
   most every CHECK_EVERY, conditionally on the copy last seen, so a palette made public now is found within about
   fifteen minutes however much traffic arrives. A search never fails on the store. */
import {
  decodeSnapshot,
  encodeSnapshot,
  SNAPSHOT_FORMAT,
  type Snapshot,
  snapshotHead
} from "@grabient/search/snapshot.ts";
import type { Env } from "@grabient/server/env.ts";
import { joined } from "@grabient/server/shared-work.ts";
import { sharedFile } from "../shared-reads.ts";
import { searchAsset } from "./files.ts";

export type SnapshotEnv = Pick<Env, "ASSETS"> & Partial<Pick<Env, "SEARCH_SNAPSHOTS">>;
/** What can keep work going after the answer: ExecutionContext's, or `waitUntil` of cloudflare:workers. */
export type Background = { waitUntil(work: Promise<unknown>): void };

const CHECK_EVERY = 5 * 60_000;
/** A request waits this long for the store, then answers from what it holds and asks again after RETRY_AFTER. */
const STORE_WAIT = 1500;
const RETRY_AFTER = 30_000;
/** How long a data center gives its isolates one copy of the store's, in seconds. */
const SHARED_FOR = 300;
/** Where a snapshot's seeds have begun (snapshotHead). */
const HEAD_BYTES = 4096;

/* by the file's format as well, so a deploy and the one it rolls back to each read a copy they know */
export const snapshotKey = (version: string) => `snapshot-${version}-f${SNAPSHOT_FORMAT}.bin`;
/** Where the first format's copy lives: read while the store holds none of this one, so the build that follows a
    format's deploy goes on from the site as it stood, and searches find it until then. */
const firstFormatKey = (version: string) => `snapshot-${version}.bin`;

/** The copy this deploy shipped. */
export async function shippedSnapshot(env: Pick<Env, "ASSETS">): Promise<Snapshot> {
  return decodeSnapshot(await (await searchAsset(env, "snapshot.bin")).arrayBuffer());
}

const ETAG = "X-Snapshot-Etag";
const BUILT_AT = "X-Snapshot-Built-At";
const READ_AT = "X-Snapshot-Read-At";
interface StoredRead {
  seenEtag?: string;
  since?: number;
  /** an isolate's first read, which takes this data center's copy, a few minutes old at most, since the store stands in
      one place and every search of the isolate waits for that read */
  near?: boolean;
  /** told when the store was read for that copy */
  readAt?: (at: number) => void;
}
/** The stored copy of this model version: null when there is none, "same" when it is the one seen last or was built no
    later than `since`, whose rows are then not read. */
async function storedSnapshot(
  store: R2Bucket,
  version: string,
  { seenEtag, since = 0, near = false, readAt }: StoredRead = {}
): Promise<{ snapshot: Snapshot; etag: string } | "same" | null> {
  const name = snapshotKey(version);
  const read = async (): Promise<Response | "same" | null> => {
    const unseen = seenEtag ? { onlyIf: { etagDoesNotMatch: seenEtag } } : undefined;
    const object =
      (await store.get(name, unseen)) ?? (await store.get(firstFormatKey(version), unseen));
    if (!object) return null;
    if (!("body" in object)) return "same";
    return new Response(object.body, {
      headers: {
        [ETAG]: object.etag,
        [BUILT_AT]: object.customMetadata?.builtAt ?? "",
        [READ_AT]: String(Date.now())
      }
    });
  };
  const file = !near
    ? await read()
    : await sharedFile(`search/${name}`, SHARED_FOR, async () => {
        const file = await read();
        return file === "same" ? null : file;
      });
  if (!file || file === "same") return file;
  readAt?.(Number(file.headers.get(READ_AT)) || Date.now());
  if (Number(file.headers.get(BUILT_AT) || Number.POSITIVE_INFINITY) <= since) {
    await file.body?.cancel();
    return "same";
  }
  return {
    snapshot: decodeSnapshot(await file.arrayBuffer()),
    etag: file.headers.get(ETAG) ?? ""
  };
}

/** Stores a build, with what the schedule's idle run compares in its metadata: when it was built, the state of the site
    it was built from and the work it still owes. Returns its size. */
export async function storeSnapshot(store: R2Bucket, snapshot: Snapshot): Promise<number> {
  const bytes = encodeSnapshot(snapshot);
  await store.put(snapshotKey(snapshot.version), bytes, {
    httpMetadata: { contentType: "application/octet-stream" },
    customMetadata: {
      builtAt: String(snapshot.builtAt),
      palettes: String(snapshot.seeds.length),
      collections: String(snapshot.slugs.length),
      mark: snapshot.mark,
      pending: String(snapshot.pending)
    }
  });
  return bytes.length;
}

/** What the stored copy says of itself without its body; null when there is none or its metadata lacks these. */
export async function storedMark(
  store: R2Bucket,
  version: string
): Promise<Pick<Snapshot, "builtAt" | "mark" | "pending"> | null> {
  const meta = (await store.head(snapshotKey(version)))?.customMetadata;
  const builtAt = Number(meta?.builtAt);
  const pending = Number(meta?.pending);
  return meta?.mark && Number.isFinite(builtAt) && Number.isFinite(pending)
    ? { builtAt, mark: meta.mark, pending }
    : null;
}

/** The newer of the shipped and the stored copy, as a build starts from it, and which it is. Reads the store whole, so
    only the schedule calls it. */
export async function latestSnapshot(
  env: SnapshotEnv
): Promise<{ snapshot: Snapshot; from: "assets" | "store" }> {
  const base = await shippedSnapshot(env);
  const stored = env.SEARCH_SNAPSHOTS
    ? await storedSnapshot(env.SEARCH_SNAPSHOTS, base.version).catch(() => null)
    : null;
  return stored &&
    stored !== "same" &&
    stored.snapshot.d === base.d &&
    stored.snapshot.builtAt > base.builtAt
    ? { snapshot: stored.snapshot, from: "store" }
    : { snapshot: base, from: "assets" };
}

interface Holder {
  held?: { snapshot: Snapshot; from: "assets" | "store" };
  first?: Promise<Snapshot | null>;
  seenEtag?: string;
  checkedAt: number;
}
// by the assets binding: an isolate keeps its bindings from request to request
const holders = new WeakMap<Fetcher, Holder>();

function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let stop = () => {};
  const late = new Promise<undefined>(done => {
    const timer = setTimeout(done, ms);
    stop = () => clearTimeout(timer);
  });
  return Promise.race([work, late]).finally(() => stop());
}

/* The stored copy when it is newer than `current`, else null. A store that is slow or fails is asked again after
   RETRY_AFTER; a copy passed over is not downloaded again. */
async function newerThan(
  env: SnapshotEnv,
  holder: Holder,
  current: Pick<Snapshot, "version" | "d" | "builtAt">
): Promise<Snapshot | null> {
  if (!env.SEARCH_SNAPSHOTS) return null;
  try {
    const found = await within(
      storedSnapshot(env.SEARCH_SNAPSHOTS, current.version, {
        seenEtag: holder.seenEtag,
        since: current.builtAt,
        near: !holder.held,
        // a copy some minutes old is looked past that much sooner
        readAt: at => {
          holder.checkedAt = Math.min(holder.checkedAt, at);
        }
      }),
      STORE_WAIT
    );
    if (found === undefined) {
      holder.checkedAt = Date.now() - CHECK_EVERY + RETRY_AFTER;
      return null;
    }
    if (!found || found === "same") return null;
    holder.seenEtag = found.etag;
    const next = found.snapshot;
    return next.version === current.version &&
      next.d === current.d &&
      next.builtAt > current.builtAt
      ? next
      : null;
  } catch (error) {
    holder.checkedAt = Date.now() - CHECK_EVERY + RETRY_AFTER;
    console.error(
      "search snapshot: the store could not be read",
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

function readable(file: Uint8Array): Snapshot | null {
  try {
    return decodeSnapshot(file);
  } catch {
    return null;
  }
}
/* An isolate's first read of the snapshot: the store's copy when it is newer than the shipped one, which is then never
   read past its head: reading a copy whole takes some ten milliseconds, and the site changes a dozen times a day, so
   the store's is newer soon after every deploy. */
function readFirst(env: SnapshotEnv, own: Holder): Promise<Snapshot | null> {
  const first: Promise<Snapshot | null> = (async () => {
    const shipped = await searchAsset(env, "snapshot.bin")
      .then(async file => new Uint8Array(await file.arrayBuffer()))
      .catch(() => null);
    const base = shipped && snapshotHead(shipped.subarray(0, HEAD_BYTES));
    if (!base) return null;
    own.checkedAt = Date.now();
    const newer = await newerThan(env, own, base);
    const snapshot = newer ?? readable(shipped);
    if (!snapshot) return null;
    const read = { snapshot, from: newer ? ("store" as const) : ("assets" as const) };
    if (!own.held || read.snapshot.builtAt > own.held.snapshot.builtAt) own.held = read;
    return own.held.snapshot;
  })().finally(() => {
    if (own.first === first) own.first = undefined;
  });
  own.first = first;
  return first;
}

/** The snapshot to answer from. Calls that arrive while an isolate reads its first wait for that read beside a timer of
    their own, and read it themselves when it has not come by then (@grabient/server/shared-work.ts); a later check of
    the store runs in the background when `ctx` is given. */
export async function loadSnapshot(env: SnapshotEnv, ctx?: Background): Promise<Snapshot | null> {
  let holder = holders.get(env.ASSETS);
  if (!holder) {
    holder = { checkedAt: 0 };
    holders.set(env.ASSETS, holder);
  }
  const { held } = holder;
  if (!held) {
    const own = holder;
    const begun = own.first;
    if (!begun) return readFirst(env, own);
    return joined(begun, () =>
      own.first === begun ? readFirst(env, own) : loadSnapshot(env, ctx)
    );
  }
  if (Date.now() - holder.checkedAt >= CHECK_EVERY) {
    holder.checkedAt = Date.now();
    const own = holder;
    const looking = newerThan(env, own, held.snapshot).then(found => {
      if (found && own.held && found.builtAt > own.held.snapshot.builtAt)
        own.held = { snapshot: found, from: "store" };
    });
    if (ctx) ctx.waitUntil(looking);
    else await looking;
  }
  return holder.held?.snapshot ?? null;
}

/** What this isolate answers from, for `GET /api/search/status`. */
export async function snapshotStatus(env: SnapshotEnv, ctx?: Background) {
  const snapshot = await loadSnapshot(env, ctx);
  const from = holders.get(env.ASSETS)?.held?.from;
  return snapshot && from
    ? {
        available: true as const,
        version: snapshot.version,
        builtAt: snapshot.builtAt,
        from,
        palettes: snapshot.seeds.length,
        titled: snapshot.titles.filter(Boolean).length,
        collections: snapshot.slugs.length,
        said: snapshot.said.length,
        pending: snapshot.pending
      }
    : { available: false as const };
}

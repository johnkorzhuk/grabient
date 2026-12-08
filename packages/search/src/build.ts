/* A build of the snapshot from the site. It copies the rows the previous snapshot holds and measures only new palettes,
   since a palette's vector depends on its seed and the model alone, so the same input gives the same bytes wherever it
   runs. Apart from the file's reading (snapshot.ts), which every isolate loads as it starts: only the schedule's job
   and the scripts build. */
import { type Rows, rowOf, type Snapshot, subjectOf, textMark } from "./snapshot.ts";
import { normalizeQuery } from "./text.ts";
import { type Tower, textSide } from "./tower.ts";
import { collectionText, collectionVectorFrom, seedVector } from "./vectors.ts";

/** New palettes measured in one build, about a millisecond each; the rest wait for the next build. */
const MEASURED_PER_BUILD = 4000;
const EMBED_BATCH = 50;

/** A public collection as a build reads it: its palettes in order, without the ones voted out. */
export interface SiteCollection {
  slug: string;
  title: string;
  description: string;
  tags: string[];
  seeds: string[];
}

/** What is public, as a build reads it. */
export interface Site {
  /** the gallery, oldest first */
  seeds: string[];
  collections: SiteCollection[];
  /** seed to every title a palette is given, a line each */
  titles: Map<string, string>;
  /** seed to the names its descriptions write, as words a space apart */
  described?: Map<string, string>;
  /** the tags its collections carry with their words in the site's other languages, as a snapshot keeps them */
  said?: string[][];
  mark: string;
}

export interface BuildOptions {
  /** Raw embeddings of the model's embedder for these texts, in order; null for one that failed. Without it no text is
      embedded. */
  embed?: (texts: string[]) => Promise<(ArrayLike<number> | null)[]>;
  /** new palettes measured at most */
  limit?: number;
  now?: number;
}

export interface BuildStats {
  palettes: number;
  measured: number;
  reused: number;
  /** palettes left for the next build */
  pending: number;
  notPalettes: number;
  titled: number;
  collections: number;
  embedded: number;
  /** texts whose embedding failed, tried again by the next build */
  textsOwed: number;
  withoutText: number;
}

function quantizeInto(table: Rows, d: number, i: number, values: ArrayLike<number>): void {
  let max = 1e-9;
  for (let j = 0; j < d; j++) max = Math.max(max, Math.abs(values[j]));
  const scale = max / 127;
  table.scale[i] = scale;
  for (let j = 0; j < d; j++) table.q[i * d + j] = Math.round(values[j] / scale);
}

function copyRow(to: Rows, i: number, from: Rows, j: number, d: number): void {
  to.scale[i] = from.scale[j];
  to.q.set(from.q.subarray(j * d, (j + 1) * d), i * d);
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** The site as a snapshot, from the previous one of the same model: its rows are copied, only new palettes are measured
    and only new or changed collection texts embedded, so a build costs what changed. A collection's vector is made from
    its palettes' int8 rows, measured a moment or a month ago, so the bytes never depend on when. */
export async function buildSnapshot(
  model: Tower,
  site: Site,
  previous: Snapshot | null,
  options: BuildOptions = {}
): Promise<{ snapshot: Snapshot; stats: BuildStats }> {
  const d = model.d;
  const before =
    previous && previous.version === model.version && previous.d === d ? previous : null;
  const limit = options.limit ?? MEASURED_PER_BUILD;
  const stats: BuildStats = {
    palettes: 0,
    measured: 0,
    reused: 0,
    pending: 0,
    notPalettes: 0,
    titled: 0,
    collections: 0,
    embedded: 0,
    textsOwed: 0,
    withoutText: 0
  };

  // palettes: the gallery, then members of public collections it lacks, each row copied or measured
  const seeds: string[] = [];
  const sources: (number | number[])[] = [];
  const harmonyNames: string[] = [];
  for (const seed of new Set([...site.seeds, ...site.collections.flatMap(c => c.seeds)])) {
    const i = before?.at.get(seed);
    if (before && i !== undefined) {
      seeds.push(seed);
      sources.push(i);
      harmonyNames.push(before.harmonies[before.harmony[i]]);
      stats.reused++;
      continue;
    }
    if (stats.measured >= limit) {
      stats.pending++;
      continue;
    }
    const own = seedVector(model, seed);
    if (!own) {
      stats.notPalettes++;
      continue;
    }
    seeds.push(seed);
    sources.push(own.values);
    harmonyNames.push(own.harmony);
    stats.measured++;
  }
  const n = seeds.length;
  const palettes: Rows = { n, scale: new Float32Array(n), q: new Int8Array(n * d) };
  sources.forEach((from, i) => {
    if (typeof from === "number") copyRow(palettes, i, before!.palettes, from, d);
    else quantizeInto(palettes, d, i, from);
  });
  const at = new Map(seeds.map((seed, i) => [seed, i]));
  const harmonies = [...new Set(harmonyNames)].sort();
  stats.palettes = n;

  // collections: a text vector stands for as long as its text does
  const held = site.collections
    .map(c => {
      const text = collectionText(c.title, c.description, c.tags);
      return {
        ...c,
        text,
        mark: text && textMark(text),
        members: c.seeds.flatMap(seed => at.get(seed) ?? [])
      };
    })
    .filter(c => c.members.length);
  const m = held.length;
  const texts = new Float32Array(m * d);
  const textOf = new Array<string>(m).fill("");
  const was = new Map((before?.slugs ?? []).map((slug, i) => [slug, i]));
  const keepText = (i: number, j: number) => {
    texts.set(before!.texts.subarray(j * d, (j + 1) * d), i * d);
    textOf[i] = before!.textOf[j];
  };
  const toEmbed: number[] = [];
  held.forEach((c, i) => {
    const j = was.get(c.slug);
    if (j !== undefined && c.mark && before!.textOf[j] === c.mark) keepText(i, j);
    else if (c.text) toEmbed.push(i);
  });
  if (options.embed) {
    for (let k = 0; k < toEmbed.length; k += EMBED_BATCH) {
      const batch = toEmbed.slice(k, k + EMBED_BATCH);
      const made = await options
        .embed(batch.map(i => held[i].text))
        .catch(() => batch.map(() => null));
      batch.forEach((i, b) => {
        const embedding = made[b];
        if (
          !embedding ||
          embedding.length !== model.demb ||
          !Array.prototype.every.call(embedding, Number.isFinite)
        ) {
          return;
        }
        texts.set(textSide(model, embedding), i * d);
        textOf[i] = held[i].mark;
        stats.embedded++;
      });
    }
  }
  // a text not embedded now keeps its old vector under its old mark, so the next build tries again
  for (const i of toEmbed) {
    if (textOf[i]) continue;
    const j = was.get(held[i].slug);
    if (j !== undefined && before!.textOf[j]) keepText(i, j);
    if (options.embed) stats.textsOwed++;
  }
  const collections: Rows = { n: m, scale: new Float32Array(m), q: new Int8Array(m * d) };
  held.forEach((c, i) => {
    const j = was.get(c.slug);
    const memberSeeds = c.members.map(row => seeds[row]);
    if (
      j !== undefined &&
      before!.textOf[j] === textOf[i] &&
      sameList(
        before!.names[j].members.map(row => before!.seeds[row]),
        memberSeeds
      )
    ) {
      copyRow(collections, i, before!.collections, j, d);
      return;
    }
    const words = textOf[i] ? texts.subarray(i * d, (i + 1) * d) : null;
    quantizeInto(
      collections,
      d,
      i,
      collectionVectorFrom(
        words,
        c.members.map(row => rowOf(palettes, d, row))
      )
    );
  });
  stats.collections = m;
  stats.withoutText = textOf.filter(text => !text).length;

  const titles = seeds.map(seed => site.titles.get(seed) ?? "");
  stats.titled = titles.filter(Boolean).length;
  const snapshot: Snapshot = {
    version: model.version,
    d,
    builtAt: options.now ?? Date.now(),
    seeds,
    at,
    harmonies,
    harmony: harmonyNames.map(name => harmonies.indexOf(name)),
    palettes,
    slugs: held.map(c => c.slug),
    collections,
    titles,
    names: held.map(c => ({
      words: [c.title, ...c.tags].join(" "),
      subject: normalizeQuery(subjectOf(c.title)),
      members: c.members
    })),
    described: seeds.map(seed => site.described?.get(seed) ?? ""),
    said: site.said ?? [],
    texts,
    textOf,
    mark: site.mark,
    pending: stats.pending + stats.textsOwed
  };
  return { snapshot, stats };
}

/* The snapshot: everything the free search answers from, in one file. It holds every public palette's vector (int8 rows
   with a scale each), every public collection's, every title each palette is given and the names its descriptions
   write, what each collection is called and holds, and what the site calls the collections' tags in its other
   languages. This is the file as every search reads it; a build of it from the site is build.ts, which only the
   schedule's job loads.

   The file is one JSON head line padded with spaces to a 4-byte boundary, then palette scales (float32), palette rows
   (int8), collection scales, collection rows, and the collections' text vectors (float32). */

export const SNAPSHOT_FORMAT = 1;

export interface Rows {
  n: number;
  scale: Float32Array;
  q: Int8Array;
}

/** What a collection is called (its title and tags, and its title's subject) and which palette rows it holds. */
export interface CollectionName {
  words: string;
  subject: string;
  members: number[];
}

export interface Snapshot {
  version: string;
  d: number;
  builtAt: number;
  seeds: string[];
  at: Map<string, number>;
  harmonies: string[];
  /** each palette's relationship, as an index of `harmonies` */
  harmony: number[];
  palettes: Rows;
  slugs: string[];
  collections: Rows;
  /** every title each palette is given, a line each (Grabient's, then those of the public collections whose words
      anyone may read), or "" */
  titles: string[];
  names: CollectionName[];
  /** the names each palette's descriptions write, as words a space apart, or "" */
  described: string[];
  /** the tags public collections carry that the site says in its other languages too, the most carried first: each
      tag as written, then its words in those languages as a query is read (normalizeQuery), each once */
  said: string[][];
  /** each collection's text as a vector, kept so only a changed text is embedded again */
  texts: Float32Array;
  /** the mark of the text each vector was made from (textMark), "" for none */
  textOf: string[];
  /** the state of the site this was built from */
  mark: string;
  /** what the next build still owes: palettes not measured yet and texts whose embedding failed */
  pending: number;
}

interface Head {
  format: number;
  version: string;
  d: number;
  builtAt: number;
  mark: string;
  pending: number;
  seeds: string[];
  harmonies: string[];
  harmony: number[];
  titles: string[];
  collections: { slug: string; words: string; subject: string; members: number[]; text: string }[];
  /** [row, names] for each palette whose descriptions write names, left out when none does */
  described?: [number, string][];
  /** [tag, ...its words in other languages], left out when the site says none */
  said?: string[][];
}

export function encodeSnapshot(s: Snapshot): Uint8Array {
  const described = s.described.flatMap((words, row): [number, string][] =>
    words ? [[row, words]] : []
  );
  const head: Head = {
    format: SNAPSHOT_FORMAT,
    version: s.version,
    d: s.d,
    builtAt: s.builtAt,
    mark: s.mark,
    pending: s.pending,
    seeds: s.seeds,
    harmonies: s.harmonies,
    harmony: s.harmony,
    titles: s.titles,
    collections: s.slugs.map((slug, i) => ({
      slug,
      words: s.names[i].words,
      subject: s.names[i].subject,
      members: s.names[i].members,
      text: s.textOf[i]
    })),
    ...(described.length ? { described } : {}),
    ...(s.said.length ? { said: s.said } : {})
  };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = Math.ceil((json.length + 1) / 4) * 4;
  const parts = [s.palettes.scale, s.palettes.q, s.collections.scale, s.collections.q, s.texts].map(
    a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
  );
  const out = new Uint8Array(start + parts.reduce((sum, part) => sum + part.length, 0));
  out.fill(0x20, json.length, start - 1);
  out.set(json);
  out[start - 1] = 0x0a;
  let at = start;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export function decodeSnapshot(bytes: ArrayBuffer | Uint8Array): Snapshot {
  // a copy of its own: a Node Buffer is a window on shared memory, and the rows below are views of it
  const u8 =
    bytes instanceof Uint8Array
      ? (Uint8Array.prototype.slice.call(bytes) as Uint8Array)
      : new Uint8Array(bytes);
  const nl = u8.indexOf(0x0a);
  if (nl < 0) throw new Error("Not a search snapshot");
  const head = JSON.parse(new TextDecoder().decode(u8.subarray(0, nl))) as Head;
  if (head.format !== SNAPSHOT_FORMAT) {
    throw new Error(`Search snapshot format ${head.format}: this code reads ${SNAPSHOT_FORMAT}`);
  }
  const n = head.seeds.length;
  const m = head.collections.length;
  const d = head.d;
  if (u8.byteLength - nl - 1 !== n * 4 + n * d + m * 4 + m * d + m * d * 4) {
    throw new Error("Search snapshot rows do not match its head");
  }
  const buffer = u8.buffer as ArrayBuffer;
  let at = u8.byteOffset + nl + 1;
  const floats = (count: number) => {
    const a =
      at % 4
        ? new Float32Array(buffer.slice(at, at + count * 4))
        : new Float32Array(buffer, at, count);
    at += count * 4;
    return a;
  };
  const ints = (count: number) => {
    const a = new Int8Array(buffer, at, count);
    at += count;
    return a;
  };
  const palettes: Rows = { n, scale: floats(n), q: ints(n * d) };
  const collections: Rows = { n: m, scale: floats(m), q: ints(m * d) };
  return {
    version: head.version,
    d,
    builtAt: head.builtAt,
    seeds: head.seeds,
    at: new Map(head.seeds.map((seed, i) => [seed, i])),
    harmonies: head.harmonies,
    harmony: head.harmony,
    palettes,
    slugs: head.collections.map(c => c.slug),
    collections,
    titles: head.titles,
    names: head.collections.map(c => ({ words: c.words, subject: c.subject, members: c.members })),
    described: describedOf(head.described, n),
    said: saidOf(head.said),
    texts: floats(m * d),
    textOf: head.collections.map(c => c.text),
    mark: head.mark,
    pending: head.pending
  };
}

/* a copy's description names by row: a pair this code cannot read is passed over, so every copy decodes */
function describedOf(pairs: unknown, n: number): string[] {
  const out = new Array<string>(n).fill("");
  if (!Array.isArray(pairs)) return out;
  for (const pair of pairs)
    if (
      Array.isArray(pair) &&
      Number.isInteger(pair[0]) &&
      pair[0] >= 0 &&
      pair[0] < n &&
      typeof pair[1] === "string"
    )
      out[pair[0]] = pair[1];
  return out;
}

/* a copy's tags in other languages: a list this code cannot read is passed over, so every copy decodes */
const saidOf = (lists: unknown): string[][] =>
  Array.isArray(lists)
    ? lists.filter(
        (list): list is string[] =>
          Array.isArray(list) && list.length > 1 && list.every(word => typeof word === "string")
      )
    : [];

/** The fields a snapshot's head leads with, read from the start of its file alone: encodeSnapshot writes them before
    the seeds. Null when the bytes hold no such start or another format. */
export function snapshotHead(
  start: Uint8Array
): Pick<Snapshot, "version" | "d" | "builtAt" | "mark" | "pending"> | null {
  const text = new TextDecoder().decode(start);
  const end = text.indexOf(',"seeds":');
  if (end < 0) return null;
  const head = JSON.parse(`${text.slice(0, end)}}`) as Omit<Head, "seeds">;
  if (head.format !== SNAPSHOT_FORMAT) return null;
  const { version, d, builtAt, mark, pending } = head;
  return { version, d, builtAt, mark, pending };
}

/** One row as the numbers it stands for. */
export const rowOf = (table: Rows, d: number, i: number): number[] =>
  Array.from({ length: d }, (_, j) => table.q[i * d + j] * table.scale[i]);

/** A text as a short word (bryc's public-domain cyrb53, 53 bits, then the length): enough to tell that a collection's
    text changed. */
export function textMark(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    a = Math.imul(a ^ ch, 2654435761);
    b = Math.imul(b ^ ch, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}.${text.length.toString(36)}`;
}

/* A title names its subject, sometimes with the form it comes in: the subject is what people search for. */
const FORM =
  /\s+(?:color palettes?|colour palettes?|color schemes?|gradients?|swatch(?:es)?|palettes?|colors|colours)$/i;
export function subjectOf(title: string): string {
  const whole = title.trim();
  const subject = whole.replace(FORM, "").replace(FORM, "").trim();
  return subject || whole;
}

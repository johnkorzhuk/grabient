/* The snapshot: everything the free search answers from, in one file. It holds every public palette's vector (int8 rows
   with a scale each), every public collection's, every title each palette is given and the names its descriptions
   write, what each collection is called and holds, and what the site calls the collections' tags in its other
   languages. This is the file as every search reads it; a build of it from the site is build.ts, which only the
   schedule's job loads.

   The file is one JSON head line padded with spaces to a 4-byte boundary, then palette scales (float32), palette rows
   (int8), collection scales, collection rows, the collections' text vectors (float32), and from format 2 the tags of
   the vocabulary's phrases (TAG_BYTES each). A copy of format 1 has none, and every search reads one. */

export const SNAPSHOT_FORMAT = 2;
const FORMATS: readonly number[] = [1, SNAPSHOT_FORMAT];
/** A phrase's tag: how many colors it shows, with 128 added where the phrase is a search of its own, then five colors
    of three bytes. */
export const TAG_BYTES = 16;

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
  /** each phrase of the vocabulary of this version as a tag (TAG_BYTES), by its row; none in a copy of format 1, or
      where the build had no vocabulary */
  tags?: Uint8Array;
  /** the phrase the next build reads the tags again from: each reads a few hundred */
  tagsNext?: number;
  /** how many phrases from `tagsNext` on no build has read from this site's palettes by this rule yet: whoever asks for
      one of those works it out */
  tagsUnread?: number;
  /** the number of the rule the tags were made by (apps/web server/search/tags.ts TAGS_RULE) */
  tagsRule?: number;
  /** the state of the site this was built from */
  mark: string;
  /** what the next build still owes: palettes not measured yet, texts whose embedding failed and phrases whose tag no
      build has read yet */
  pending: number;
}

/** The colors a phrase shows as a tag, and whether it is a search of its own, from the snapshot's table. */
export function tagAt(tags: Uint8Array, row: number): { colors: string[]; plain: boolean } {
  const at = row * TAG_BYTES;
  const head = tags[at];
  const colors: string[] = [];
  for (let i = 0; i < (head & 127); i++) {
    const c = at + 1 + 3 * i;
    const n = (tags[c] << 16) | (tags[c + 1] << 8) | tags[c + 2];
    colors.push(`#${n.toString(16).padStart(6, "0")}`);
  }
  return { colors, plain: head > 127 };
}
/** Writes a phrase's tag into the table. */
export function writeTag(
  tags: Uint8Array,
  row: number,
  { colors, plain }: { colors: readonly string[]; plain: boolean }
): void {
  const at = row * TAG_BYTES;
  tags.fill(0, at, at + TAG_BYTES);
  tags[at] = colors.length | (plain ? 128 : 0);
  colors.forEach((hex, i) => {
    const n = Number.parseInt(hex.slice(1), 16);
    tags.set([n >> 16, (n >> 8) & 255, n & 255], at + 1 + 3 * i);
  });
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
  /** how many phrases have their tags at the end of the file */
  tagged?: number;
  tagsNext?: number;
  tagsUnread?: number;
  tagsRule?: number;
}

export function encodeSnapshot(s: Snapshot): Uint8Array {
  const described = s.described.flatMap((words, row): [number, string][] =>
    words ? [[row, words]] : []
  );
  const head: Head = {
    // a copy without the tags is the first format's to the byte
    format: s.tags ? SNAPSHOT_FORMAT : 1,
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
    ...(s.said.length ? { said: s.said } : {}),
    ...(s.tags
      ? {
          tagged: s.tags.length / TAG_BYTES,
          tagsNext: s.tagsNext ?? 0,
          ...(s.tagsUnread ? { tagsUnread: s.tagsUnread } : {}),
          ...((s.tagsRule ?? 1) > 1 ? { tagsRule: s.tagsRule } : {})
        }
      : {})
  };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = Math.ceil((json.length + 1) / 4) * 4;
  const parts = [
    s.palettes.scale,
    s.palettes.q,
    s.collections.scale,
    s.collections.q,
    s.texts,
    ...(s.tags ? [s.tags] : [])
  ].map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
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
  if (!FORMATS.includes(head.format)) {
    throw new Error(`Search snapshot format ${head.format}: this code reads ${FORMATS.join(", ")}`);
  }
  const n = head.seeds.length;
  const m = head.collections.length;
  const d = head.d;
  const tagged = head.tagged ?? 0;
  if (u8.byteLength - nl - 1 !== n * 4 + n * d + m * 4 + m * d + m * d * 4 + tagged * TAG_BYTES) {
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
  const texts = floats(m * d);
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
    texts,
    textOf: head.collections.map(c => c.text),
    ...(tagged
      ? {
          tags: new Uint8Array(buffer, at, tagged * TAG_BYTES),
          tagsNext: Number(head.tagsNext) || 0,
          tagsUnread: Number(head.tagsUnread) || 0,
          // a copy that says none is of the first rule
          tagsRule: Number(head.tagsRule) || 1
        }
      : {}),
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
  if (!FORMATS.includes(head.format)) return null;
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

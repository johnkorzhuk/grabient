/* The build's size budgets: what a reader's phone downloads before a page can run, and what the Worker loads. Read
   from a build's output, staging's or production's; ci:build and deploy:production run it after their build, so a
   deploy over budget stops before it deploys. Prints every figure beside its budget and exits 1 when one is over.
     node scripts/budget.ts [output folder, .cloudflare/output by default]
   Each budget is the trimmed figure and about 5% more, so a real regression fails and a small change does not. A
   change that needs more raises its budget here, in the same commit, saying why. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

type Chunk = { file: string; isEntry?: boolean; imports?: string[]; src?: string };
type Manifest = Record<string, Chunk>;

const KB = 1000;
const KIB = 1024;

/** Each page's start: the client's entry, the chunk its route's component is split into, and what the page asks for
    as it starts with no input, each with every chunk its static imports reach. Modules are named as the manifest keys
    them. */
const PAGES: Record<string, { route: string; also?: string[]; budget: number }> = {
  /* 30 Dec 2026: Solid 2 as it was released, with the router's, Start's and the queries' versions built on it, took it
     from 284.5 KB to 287.4; a choice drawn before the route takes it, the menu made ahead of its press and the bar's
     tween played as one picture to 288.3; one copy of the serializer for Solid and Start, the newer one, to 292.4; and
     Start's client without what calls a server function, of which the site has none (vite.config.ts), to 278.0 */
  /* the lists and the collections as the server draws them, each page its own document (features/reading/, the same
     day): what a page starts with is the frame and what answers on it as it stands, and its components, what names a
     palette and the editor's own come as a reader reaches for them. It took this one from 278.0 to 188.9 */
  /* an audit on every kind of device (1 Jan 2027), 0.6 KB: a tab's answer to its press (app/navigation.ts), the depth of
     a page noted as it is hidden, which a tab a phone let go comes back to (features/reading/depth.ts), and what a
     panel over the page does with a second tap in its place and with Back (ui/dismiss.ts). It took this one from 190.4
     to 191.1, and a palette's, with what its own page mends, by 1.5 */
  "/": { route: "src/routes/index.tsx", budget: 191.2 },
  /* the same, as "/", took it from 288.1 to 281.2, and its page as the server draws it to 188.9 */
  "/palettes": { route: "src/routes/palettes/{-$order}.{-$frame}.tsx", budget: 191.2 },
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that waits on the
     start is told, 2.48 KB of the start every page shares, took it from 282.47 KB to 284.95 */
  /* the changes of 30 Dec 2026, as "/", took it from 285.4 to 278.3, and its page as the server draws it to 188.9 */
  "/collections": { route: "src/routes/collections/{-$order}.{-$frame}.tsx", budget: 191.2 },
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that waits on the
     start is told, 2.49 KB of the start every page shares, took it from 278.76 KB to 281.25 */
  /* the lower part of its page made anew (28 Dec 2026, John: "feels sloppily done ... perhaps we should add a toggle here
     or read the global color user options so the user can see and copy the different color formats"): the Color format
     control, the strips' presses and arrows and every code written in another format as they stand
     (features/collections/Foot.tsx, Colors.tsx, strips.ts) took it from 281.80 KB to 282.45. The shades' and matching
     colors' math left it, being the server's now (server/collections/color.ts), and what draws a list anew loads once
     the page is idle (strips-draw.ts) */
  /* the changes of 30 Dec 2026, as "/", took it from 282.5 to 275.9, and its page as the server draws it to 189.3: its
     own code is no more a part of its start */
  "a collection": { route: "src/routes/$id/index.tsx", budget: 191.7 },
  /* the first screen, which the server draws and the browser takes up in place, and nothing that follows it (30 Dec 2026:
     features/editor/Editor.tsx) */
  "a palette": {
    route: "src/routes/$id/index.tsx",
    also: ["src/features/editor/Editor.tsx"],
    budget: 269.1
  },
  /* and once it stands, each in its turn: the side's rows and the rail, the sheet, and what makes the copies and the
     files. All of it was counted with the page while it started with all of it: the editor's code was asked for as the
     page started, while the static page held its place, and its sheet's with it beside the page or once the first screen
     stood on a phone; the slow-press report (app/slow-press.ts, 6 Dec 2026), 2.48 KB of the start every page shares,
     took it from 349.53 KB to 352.01; the collection's page, whose code this page shares, asking for the count of the
     palettes on screen (features/palette-use/seen.ts, 28 Dec 2026) took it past 352.5 by 0.1 */
  "a palette, its parts in": {
    route: "src/routes/$id/index.tsx",
    also: [
      "src/features/editor/Editor.tsx",
      "src/features/editor/Side.tsx",
      "src/features/editor/Sheet.tsx",
      "src/features/editor/formats.ts"
    ],
    /* and that page's lower part made anew, as "a collection" (28 Dec 2026), from 352.60 to 353.35 */
    /* the changes of 30 Dec 2026, as "/", took it to 345.0, and the lists' own code out of its start, each part a chunk
       of its own, to 336.4 */
    /* a plot's dot taken by a finger that rests on it, and passed by one that scrolls (ui/Plot.tsx, 31 Dec 2026), took
       it to 338.4 */
    budget: 340.5
  },
  /* the changes of 30 Dec 2026, as "/", took it from 221.8 to 218.5, and what names a palette, the pages' heads and the
     lists' own code out of every page's start to 193.8 */
  "/newsletter": { route: "src/routes/newsletter.tsx", budget: 196.1 },
  /* the same took it from 245.1 to 240.7 and 247.1, and its plots' dots under a finger to 248.8 on 31 Dec 2026 */
  "/about": { route: "src/routes/about.tsx", budget: 250.4 }
};
/** What every page asks for as it starts: the tab's icon, drawn again as the page first changes what it paints. */
const EVERY_PAGE = ["src/app/tab-icon.ts"];

const BUDGETS = {
  // the blob's controls and a collection's For the bots section (its bot, its picture and its strip) took the one
  // stylesheet from 28.8 KB to 29.1 on 30 Oct 2026; the strips of a collection's colors and the column its export stands
  // in (features/collections/colors.module.css), and a color's code shown in the reader's own format from the first
  // paint (ui/spelled.module.css and ColorCodes.module.css), from 29.4 to 30.1 on 28 Dec 2026; the ad's scene in layers
  // the page moves (features/list/AdScene.module.css) and a finger's screen with nothing blurred (ui/base.css) to 30.3
  // on 30 Dec 2026; a plot's dots on a touch screen, and how far around it a finger reaches them (ui/Plot.module.css),
  // a tenth further on 31 Dec 2026; the foot of a palette's picture on a touch screen (editor/Editor.module.css), two
  // tenths on 1 Jan 2027
  // what the audit on every kind of device mended (1 Jan 2027), in twenty components, took it from 31.0 to 31.8
  stylesheet: 32,
  onDemand: 12,
  names: 285,
  // the Worker counts the pages browsers load with the admins' reader of those counts (server/visits,
  // mcp/admin/visits.ts: 5 KiB). It starts with no language's messages and no old address's map: it reads a language's
  // catalog from the deploy's files when a request first needs it, and the maps when an address may first name an old
  // palette (server/i18n.ts, seo/legacy.ts), which took its start from 745 KiB to 232 on 24 Oct 2026. The versions of
  // Solid, the router and Start of 30 Dec 2026 took its start from 240.1 to 269.7, a second copy of the serializer that
  // writes a page's data among it; what a page takes ready-made and the reads that share a trip (server/drawn/,
  // collections/page.ts) to 273.3; and one copy of the serializer to 267.8. The collections that join a page as markup
  // are kept at the edge by the view they are drawn in, which the cache's keys read (cache-keys.ts,
  // features/list/appearance.ts): 1.5 KiB, to 269.3
  worker: 1360,
  workerStart: 269.7,
  // what Google's guides of Oct to Dec 2026 ask of every page took the first request from 164.9 KiB to 165.05 on
  // 4 Dec 2026: the tag Search puts on a link from its AI features (googsrc) read as a campaign's and kept with the
  // visit, a palette nobody published told apart for the index, and a search that found nothing answered 404
  // a press drawn before the page it asks for is begun (app/after-press.ts) rides in navigation.ts's chunk, which the
  // Worker bundles though only a browser runs it: 126 bytes took the first request from 165.04 KiB to 165.16 on
  // 5 Dec 2026
  // the agents' files (server/seo/agents.ts, whose words ride in the router's chunk with the routes that serve
  // them) say what the MCP server answers with nobody signed in and what it allows then (20 Dec 2026): 0.3 KiB of
  // words took the first request from 165.4 KiB to 165.69
  // the strips of a collection's colors as the server writes them (features/collections/strips-draw.ts, 28 Dec 2026) and
  // the page's lower part, Foot.tsx and Colors.tsx, took it from 165.71 to 166.14
  // the versions of 30 Dec 2026 took it to 164.1, and a collection's page read in one trip (server/collections/page.ts),
  // a still card's own markup (ui/PaletteCard.still.ts) and a choice drawn before the route takes it to 166.8; the lists'
  // and the palette's components, which load with the first page of theirs and no longer with the router, took it to 154.9
  // what every page's frame does since the audit (1 Jan 2027: app/navigation.ts) took it from 155.0 to 156.0
  firstRequest: 156.4
};

const out = process.argv[2] ?? ".cloudflare/output";
const assets = join(out, "v0/workers/default/assets");
const bundle = join(out, "v0/workers/default/bundle");
const read = (path: string) => readFileSync(path);
const manifestOf = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(dir, ".vite/manifest.json"), "utf8"));

/** Every chunk the keys' static imports reach, the keys' own included. */
function closure(manifest: Manifest, keys: string[]): Set<string> {
  const reached = new Set<string>();
  const visit = (key: string) => {
    const chunk = manifest[key];
    if (!chunk) throw new Error(`The manifest has no chunk for ${key}: update budget.ts`);
    if (reached.has(chunk.file)) return;
    reached.add(chunk.file);
    for (const next of chunk.imports ?? []) visit(next);
  };
  for (const key of keys) visit(key);
  return reached;
}

const gzip = (bytes: Buffer, level?: number) => gzipSync(bytes, level ? { level } : {}).length;

const rows: { name: string; size: number; budget: number; unit: number }[] = [];

const client = manifestOf(assets);
const entry = Object.keys(client).find(key => client[key]?.isEntry);
if (!entry) throw new Error("The client's manifest names no entry");
// level 9 per file, as Vite's report measures, the closest of gzip's levels to the zstd and brotli readers receive
const clientGzip = (file: string) => gzip(read(join(assets, file)), 9);
const started = new Set<string>();
/** The manifest's key for the chunk a route's component is split into, with whatever the route groups with it. */
const componentOf = (route: string) => {
  const split = `${route}?tsr-split=`;
  const key = Object.keys(client).find(
    key => key.startsWith(split) && key.slice(split.length).split("---").includes("component")
  );
  if (!key)
    throw new Error(
      `The manifest has no component chunk for ${route}: update the pages in budget.ts`
    );
  return key;
};
for (const [page, { route, also = [], budget }] of Object.entries(PAGES)) {
  const files = closure(client, [entry, componentOf(route), ...EVERY_PAGE, ...also]);
  for (const file of files) started.add(file);
  const size = [...files].reduce((sum, file) => sum + clientGzip(file), 0);
  rows.push({ name: `start JS, ${page}`, size, budget, unit: KB });
}

const chunks = Object.values(client);
const sheet = chunks.find(chunk => chunk.file.endsWith(".css"));
if (!sheet) throw new Error("The client's manifest names no stylesheet");
rows.push({
  name: "stylesheet",
  size: clientGzip(sheet.file),
  budget: BUDGETS.stylesheet,
  unit: KB
});

const onDemand = chunks
  .filter(chunk => chunk.file.endsWith(".js") && !started.has(chunk.file))
  .map(chunk => ({ file: chunk.file, size: clientGzip(chunk.file) }))
  .sort((a, b) => b.size - a.size)[0];
if (onDemand) {
  const name = `largest on-demand chunk (${onDemand.file.replace(/^assets\//, "")})`;
  rows.push({ name, size: onDemand.size, budget: BUDGETS.onDemand, unit: KB });
}

const names = readdirSync(join(assets, "assets")).find(file => /^color-names-.*\.txt$/.test(file));
if (!names) throw new Error("The build wrote no precise color names file");
rows.push({
  name: "precise color names",
  size: clientGzip(join("assets", names)),
  budget: BUDGETS.names,
  unit: KB
});

/* The Worker as its deploy measures it: every module, gzipped together at gzip's default level. */
const modules: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (path.endsWith(".js")) modules.push(path);
  }
};
walk(bundle);
const worker = gzip(Buffer.concat(modules.map(read)));
rows.push({ name: "Worker, all modules", size: worker, budget: BUDGETS.worker, unit: KIB });

/* What an isolate loads and runs before its first answer: the entry and every chunk its static imports reach. */
const server = manifestOf(bundle);
const serverEntry = Object.keys(server).find(key => server[key]?.isEntry);
if (!serverEntry) throw new Error("The Worker's manifest names no entry");
const isolate = closure(server, [serverEntry]);
const bundleGzip = (files: string[]) =>
  files.reduce((sum, file) => sum + gzip(read(join(bundle, file))), 0);
rows.push({
  name: "Worker, isolate start",
  size: bundleGzip([...isolate]),
  budget: BUDGETS.workerStart,
  unit: KIB
});
/* What the first request through Start adds: the router and every chunk its static imports reach, each route's module
   among them. A handler's import that only its own requests need belongs inside the handler, and this catches one that
   is not. */
const routed = [...closure(server, ["src/router.tsx"])].filter(file => !isolate.has(file));
rows.push({
  name: "Worker, first request through Start",
  size: bundleGzip(routed),
  budget: BUDGETS.firstRequest,
  unit: KIB
});

const over = rows.filter(row => row.size > row.budget * row.unit);
const width = Math.max(...rows.map(row => row.name.length));
for (const row of rows) {
  const unit = row.unit === KB ? "KB" : "KiB";
  const size = (row.size / row.unit).toFixed(1).padStart(7);
  const budget = String(row.budget).padStart(5);
  const mark = over.includes(row) ? "  OVER" : "";
  console.log(`${row.name.padEnd(width)}  ${size} ${unit.padEnd(3)} of ${budget}${mark}`);
}
console.log(
  "gzip: each client file at level 9; the Worker at the default level, all of it as one and its parts chunk by chunk"
);
if (over.length) {
  console.error(
    `${over.length} over budget: trim what grew, or raise its budget in scripts/budget.ts`
  );
  process.exit(1);
}

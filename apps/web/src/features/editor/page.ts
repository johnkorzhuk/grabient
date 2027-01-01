import { env } from "cloudflare:workers";
import {
  EFFECT_LOOK,
  EFFECT_PLAY,
  type Effect,
  isEffect,
  isVectorKind
} from "@grabient/engine/effect.ts";
import type { ParamReader } from "@grabient/engine/view.ts";
import { DEFAULT_LOCALE, locale, t } from "@grabient/i18n";
import { isServer } from "@solidjs/web";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { createStore } from "solid-js";
import { DEFAULT_FRAME, type RisingFrame } from "../../lib/orders.ts";
import { heading, headOf, type Page, type PageMeta, pageMeta } from "../../lib/page-meta.ts";
import { getJson } from "../../lib/query.ts";
import { paletteFacts } from "../../server/editor/facts.ts";
import { framesOffered } from "../../server/gallery/home.ts";
import { isSeed, readEditorPage, type SeedPage } from "./address.ts";
import { PaletteFacts } from "./facts.ts";
import { metaPage, STATIC_CSS } from "./static-page.ts";

/* A palette's page as its route reads it. The server reads what only the database knows of the palette, once, for the
   page it renders (its title, the static page crawlers read, its Markdown), and which of Rising's frames are on. A
   palette the browser opens later has the same facts in the page's language, its written words as they were written,
   asked for as a reader reaches its card, or else as its page opens; one an edit makes is named by its colors and asks
   the server nothing. A change of language loads the page anew, so a tab's facts are all in one. */

/** The router's search object as an address reads it: a number the router parsed is its digits again. */
export const searchReader = (search: Readonly<Record<string, unknown>>): ParamReader => ({
  get: name => {
    const value = search[name];
    return value === undefined || value === null
      ? null
      : typeof value === "string"
        ? value
        : JSON.stringify(value);
  }
});

/* The facts the server told this tab of the palettes it opened or may open next, by seed: the answers on their way, and
   each answer once it has come, which the editor draws from as it lands. The page is read again with each change of
   view and on Back, Forward or an undo, and a palette's written title outlasts them. The last few are kept. Only the
   browser writes them. */
const KNOWN_KEPT = 40;
/** How long a press waits for an answer asked for ahead of it before its page opens named by its colors: a moment,
    since the editor takes an answer that comes later as it lands. */
const ASK_MS = 150;
const known = new Map<string, Promise<PaletteFacts | null>>();
const [settled, setSettled] = createStore<Record<string, PaletteFacts>>({});
function know(seed: string, facts: Promise<PaletteFacts | null>) {
  known.delete(seed);
  known.set(seed, facts);
  const oldest = known.size > KNOWN_KEPT ? known.keys().next().value : undefined;
  if (oldest) known.delete(oldest);
  // written as the answer comes, never while a component that hands one in is drawn
  void facts.then(came =>
    setSettled(draft => {
      if (oldest) delete draft[oldest];
      if (came && known.get(seed) === facts) draft[seed] = came;
    })
  );
}
/** What the server said of a palette this tab asked about, once its answer has come: reactive. */
export const factsOf = (seed: string): PaletteFacts | undefined => settled[seed];
/** The editor hands in the data it opened with: the server's facts, where the document came with them. The browser's
    alone: the server draws for many tabs. */
export function keepFacts(data: PaletteData) {
  if (data.facts && !isServer) know(data.page.seed, Promise.resolve(data.facts));
}
/** In the browser, asks the server what it knows of a palette a press may open, in the page's language: as the
    pointer, the focus or a tap reaches its card, so the answer is in by the press, and else as its page opens. Never
    of a palette an edit made: its history entry names the palette its page opened on, which is another. */
export function askFacts(seed: string, state?: unknown): void {
  const opened = (state as { edits?: { opened?: unknown } } | undefined)?.edits?.opened;
  const made = opened !== undefined && opened !== seed;
  if (known.has(seed) || made || !isSeed(seed)) return;
  const language = locale();
  const query = new URLSearchParams({
    seed,
    ...(language === DEFAULT_LOCALE ? {} : { lang: language })
  });
  know(
    seed,
    getJson(`/api/palette-facts?${query}`, PaletteFacts).catch(() => {
      // asked again the next time
      known.delete(seed);
      return null;
    })
  );
}

/* the reader's own choice for an address that names no style, until they pick another (effects.ts) */
const LAID: Effect = { kind: "glass", ...EFFECT_PLAY, look: EFFECT_LOOK };

/** The page as its head says it: the generator's, whose own words its palette has none of, or the palette's. */
const headPage = (page: SeedPage, facts: PaletteFacts | null): Page =>
  page.generator ? { kind: "generator" } : metaPage(page, facts);

/* The server reads the facts and names the palette once, for the head and the static page, and the page carries
   them: naming a palette takes a phone a moment, which the browser starting on the page spends on nothing. Where the
   address names no style it names it as the glass plays it too, which is what most readers' pages call it. A palette
   the browser opens or makes later is named there, as it is drawn, by the facts it was given. */
const read = createIsomorphicFn()
  .server(async (page: SeedPage) => {
    const [facts, frames] = await Promise.all([
      paletteFacts(page.seed, page.palette, locale()),
      /* a flag's read is the isolate's own, kept a few seconds: the week's alone where it fails */
      framesOffered(env).catch((): RisingFrame[] => [DEFAULT_FRAME])
    ]);
    const meta = metaPage(page, facts);
    return {
      facts,
      frames,
      meta: pageMeta(headPage(page, facts)),
      heading: heading(meta),
      ...(page.styled || facts?.written ? {} : { laid: heading({ ...meta, effect: LAID }) })
    };
  })
  .client(async (page: SeedPage) => {
    const asked = known.get(page.seed);
    if (!asked) return { facts: null };
    const late = new Promise<null>(done => setTimeout(done, ASK_MS, null));
    return { facts: await Promise.race([asked, late]) };
  });

export interface PaletteData {
  page: SeedPage;
  facts: PaletteFacts | null;
  /** Rising's frames an admin has left on, as the server told the document: the sheet's order says them */
  frames?: RisingFrame[];
  /** the page's metadata and heading as the server wrote them */
  meta?: PageMeta;
  heading?: string;
  /** what the page calls a palette whose address names no style while the glass, a reader's choice until they pick
      another, plays over it: none where words written for it name it however it is drawn */
  laid?: string;
}

/** The route's data for a palette's address, or null when the address is no palette's. */
export async function paletteData(
  id: string,
  search: Readonly<Record<string, unknown>>
): Promise<PaletteData | null> {
  const page = readEditorPage(id, searchReader(search));
  return (
    page && {
      page,
      ...(await read(page)),
      ...(page.generator ? { heading: t("Gradient generator") } : {})
    }
  );
}

/** The page's head: its title, description, canonical, card and structured data, from its palette and view, with the
    server's facts while they are this palette's: those its page was read with, or those the tab was told since. */
export const paletteHead = (data: PaletteData) => ({
  ...headOf(
    data.meta ?? pageMeta(headPage(data.page, data.facts ?? factsOf(data.page.seed) ?? null))
  ),
  styles: [{ children: STATIC_CSS }]
});

/** The tab's title for a palette's page, as its head writes it. */
export const paletteTitle = (page: SeedPage, facts: PaletteFacts | null): string =>
  pageMeta(metaPage(page, facts)).title;

/** A window this wide or less has no room for a side: the controls follow the strip, under the first screen. */
export const NARROW = 900;

/** A part of the page with code of its own: `now` is the code where the browser has it, `load` asks for it. */
export interface Part<T> {
  now: () => T | undefined;
  load: () => Promise<T>;
}
function part<T>(bring: () => Promise<T>): Part<T> {
  let code: T | undefined;
  let coming: Promise<T> | undefined;
  return {
    now: () => code,
    load() {
      coming ??= bring().then(
        came => {
          code = came;
          return came;
        },
        (reason: unknown) => {
          // asked for again the next time
          coming = undefined;
          throw reason;
        }
      );
      return coming;
    }
  };
}
/* the server draws none of them, so its build carries none */
const inBrowser = (): never => {
  throw new Error("The editor's parts are the browser's.");
};
/** The side's rows and the rail: the editing parts. */
export const SidePart = part(
  createIsomorphicFn()
    .server(inBrowser)
    .client(() => import("./Side.tsx"))
);
/** The sheet past its name's row. */
export const SheetPart = part(
  createIsomorphicFn()
    .server(inBrowser)
    .client(() => import("./Sheet.tsx"))
);
const wide = () => !isServer && matchMedia(`(min-width: ${NARROW + 1}px)`).matches;

/** The selection's export screen's code where the address (its query) opens the screen over the editor: settled once it
    has come or cannot. The page waits for it, so the screen is the first thing it shows; code that does not come leaves
    the editor to stand without it. The browser's alone: the server's build carries none of it. */
export const loadSelectionScreen = (search: string) =>
  !import.meta.env.SSR && new URLSearchParams(search).has("selection")
    ? Promise.all([
        import("../selection/ExportScreen.tsx"),
        import("../selection/SelectionScreen.tsx").then(m => m.loadExportScreen())
      ]).catch(() => {})
    : null;

/* What a page the browser opens itself draws its effect with, where its address (its query) names one, or names no
   style and this browser's choice is the glass (glass-draw.ts stillWanted): the server drew no still for it, so its
   own is there for the first frame only if its code is. */
function loadPicture(search: string): Promise<unknown> {
  if (import.meta.env.SSR) return Promise.resolve();
  const style = new URLSearchParams(search).get("style");
  if (style === "blob")
    return Promise.all([
      import("./blob-draw.ts").then(m => m.loadBlob()),
      import("./BlobLayer.tsx"),
      import("./BlobArt.tsx")
    ]);
  if (isEffect(style) && isVectorKind(style))
    return Promise.all([
      import("./fx-draw.ts").then(m => m.loadFx()),
      import("./FxLayer.tsx"),
      import("./FxArt.tsx")
    ]);
  return import("./glass-draw.ts").then(m =>
    m.stillWanted(search) ? Promise.all([m.loadStill(), import("./GlassArt.tsx")]) : null
  );
}

/** The parts' code for the page an address (its query) opens in the browser, asked for ahead: the side and the sheet
    where they are part of its first screen, beside the page; what its picture is drawn with; and the selection's screen
    where the address opens it. Code that does not come is the part's own to say. */
export const loadParts = (search: string) =>
  Promise.all([
    ...(wide() ? [SidePart.load(), SheetPart.load()] : []),
    loadPicture(search),
    loadSelectionScreen(search)
  ]).catch(() => {});

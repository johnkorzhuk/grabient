/* Several palettes as one picture: the first a list, a collection, the collections list or a search shows, in its page's
   order, or the eight a collection's sheet picks to show it. The feature that owns the palettes reads them; this draws
   what it is handed, each palette as it was saved unless the address sets style, steps or angle for all of them.
   Turned off for the site, a montage is refused before its palettes are read. */
import { decodePalette, encodePalette } from "@grabient/engine/codec.ts";
import { effectView } from "@grabient/engine/effect.ts";
import { listedStops } from "@grabient/engine/listed.ts";
import { joined } from "@grabient/server/shared-work.ts";
import { lookKind } from "../../features/editor/look.ts";
import { PAGE } from "../../lib/cache.ts";
import { json } from "../../lib/responses.ts";
import { addressParams, type Saved, viewAt } from "../files/address.ts";
import { MONTAGE_PALETTES } from "./montage-address.ts";
import { drawSheet, drawWedges, lookOf, sheetRow } from "./paint.ts";
import {
  answerPicture,
  drawingPaused,
  type Folder,
  failure,
  type Keep,
  type PictureEnv
} from "./serve.ts";
import { sheetSvg } from "./sheet-svg.ts";
import { CARD, montageSize, SHEET } from "./size.ts";

/* How the wedges are drawn: a new drawing names itself anew, so a card kept in R2 is drawn again */
const WEDGES = "wedges-smooth";
/* How a sheet is drawn, named as the wedges are */
const SHEET_DRAWING = "sheet-2";
/** The most palettes a sheet shows: its rows. */
export const SHEET_PALETTES = 8;

export interface MontagePalette extends Saved {
  seed: string;
  /** How many like it, where its read knows: a collection's sheet weighs it between palettes that look alike. */
  likes?: number;
  /** The whole look its collection keeps it in, where it keeps one (features/editor/look.ts). */
  look?: string | null;
}

/* What a picture reads, kept a few minutes in this isolate: every size, view, HEAD and refused retry of one card reads
   the database or the search once. A read that finds nothing, or fails, is not kept. A request that comes while
   another reads waits for it beside a timer of its own, and reads for itself when it has not come by then
   (@grabient/server/shared-work.ts). */
const KEPT_MS = 180_000;
const KEPT_MAX = 256;
interface Entry<T> {
  at: number;
  value: Promise<T>;
  found?: { value: T };
}

/** Reads by key, at most `max` of them, each kept as above when `found` says it found something, and read anew for an
    address that says what it reads changed after the read began (`changed`, in milliseconds, a time still to come taken
    as now). */
export function keptReads<T>(
  found: (value: T) => boolean,
  max = KEPT_MAX
): (key: string, read: () => Promise<T>, changed?: number) => Promise<T> {
  const kept = new Map<string, Entry<T>>();
  const readAnew = (key: string, read: () => Promise<T>): Promise<T> => {
    kept.delete(key);
    if (kept.size >= max) kept.delete(kept.keys().next().value!);
    const entry: Entry<T> = { at: Date.now(), value: read() };
    const forget = () => {
      if (kept.get(key) === entry) kept.delete(key);
    };
    entry.value = entry.value.then(
      value => {
        if (found(value)) entry.found = { value };
        else forget();
        return value;
      },
      error => {
        forget();
        throw error;
      }
    );
    kept.set(key, entry);
    return entry.value;
  };
  const get = (key: string, read: () => Promise<T>, changed = 0): Promise<T> => {
    const held = kept.get(key);
    const now = Date.now();
    if (!held || now - held.at >= KEPT_MS || held.at < Math.min(changed, now))
      return readAnew(key, read);
    if (held.found) return Promise.resolve(held.found.value);
    return joined(held.value, () =>
      kept.get(key) === held ? readAnew(key, read) : get(key, read, changed)
    );
  };
  return get;
}

/** A montage's palettes, by what they are of. */
export const montagePalettes = keptReads<MontagePalette[]>(palettes => palettes.length > 0);

/** The picture of the palettes the address's feature found, the first nine of them that are palettes. */
export function montagePicture(
  request: Request,
  env: PictureEnv,
  palettes: readonly MontagePalette[],
  branded: boolean,
  keep: Keep
): Promise<Response> {
  const params = addressParams(new URL(request.url).searchParams);
  const shown = palettes.slice(0, MONTAGE_PALETTES).flatMap(saved => {
    const palette = decodePalette(saved.seed);
    if (!palette) return [];
    return [
      { seed: encodePalette(palette), palette, view: viewAt(params, palette.anchors.length, saved) }
    ];
  });
  if (!shown.length) return Promise.resolve(failure(404, "No matching palettes"));
  const { width, height } = branded ? CARD : montageSize(params);
  return answerPicture(
    request,
    env,
    {
      kind: "montage",
      branded,
      parts: [
        WEDGES,
        shown.map(({ seed, view }) => [seed, view.style, view.steps, view.angle]),
        width,
        height,
        branded
      ],
      width,
      height,
      draw: () =>
        drawWedges(
          shown.map(({ palette, view }) => lookOf(palette, view)),
          width,
          height,
          branded
        )
    },
    keep
  );
}

/** A montage route's answer: refused while drawing is off, else its palettes read once per `key` in this isolate and
    drawn. */
export async function montageAnswer(
  request: Request,
  env: PictureEnv,
  branded: boolean,
  key: string,
  read: () => Promise<MontagePalette[]>,
  keep: Keep
): Promise<Response> {
  const paused = await drawingPaused(request, env, { branded });
  if (paused) return paused;
  const palettes = await montagePalettes(key, read);
  if (!palettes.length) return json({ error: "No palettes found." }, { status: 404 });
  return montagePicture(request, env, palettes, branded, keep);
}

/** A sheet's rows: the first eight of the palettes that are palettes, each as it was saved; one its collection keeps
    playing an effect as the blend the effect is drawn from, which is how its page and its files read it. */
function sheetRows(palettes: readonly MontagePalette[]) {
  const none = new URLSearchParams();
  return palettes.slice(0, SHEET_PALETTES).flatMap(saved => {
    const palette = decodePalette(saved.seed);
    if (!palette) return [];
    const own = lookKind(saved.look) ? { ...saved, ...effectView(palette) } : saved;
    return [
      { seed: encodePalette(palette), palette, view: viewAt(none, palette.anchors.length, own) }
    ];
  });
}
/* its chips are the palette's colors as its page and its files list them, in the view its row draws */
const drawnRow = ({ palette, view }: ReturnType<typeof sheetRows>[number]) =>
  sheetRow(lookOf(palette, view), listedStops(palette, view));

/** A sheet's answer: refused while drawing is off, as a montage is, else its palettes read once per `key` in this
    isolate and the first eight drawn as rows, each as it was saved: a search's first eight, or the eight that show a
    collection best (answers.ts). It is kept in R2 under `folder`. */
export async function sheetAnswer(
  request: Request,
  env: PictureEnv,
  key: string,
  read: () => Promise<MontagePalette[]>,
  folder: Folder,
  keep: Keep
): Promise<Response> {
  const paused = await drawingPaused(request, env, { branded: false });
  if (paused) return paused;
  const shown = sheetRows(await montagePalettes(key, read));
  if (!shown.length) return json({ error: "No palettes found." }, { status: 404 });
  const { width, height } = SHEET;
  return answerPicture(
    request,
    env,
    {
      kind: "sheet",
      branded: false,
      kept: folder,
      parts: [
        SHEET_DRAWING,
        shown.map(({ seed, view }) => [seed, view.style, view.steps, view.angle]),
        width,
        height
      ],
      width,
      height,
      draw: () => drawSheet(shown.map(drawnRow), width, height)
    },
    keep
  );
}

/** The same sheet as SVG: shapes and text, no drawing to pay for, so no allowance and no pause. Its page names the PNG
    to image searches, so the SVG asks to be left out of them. */
export async function sheetSvgAnswer(
  key: string,
  read: () => Promise<MontagePalette[]>,
  title: () => Promise<string>
): Promise<Response> {
  const [palettes, named] = await Promise.all([montagePalettes(key, read), title()]);
  const shown = sheetRows(palettes);
  if (!shown.length) return json({ error: "No palettes found." }, { status: 404 });
  return new Response(sheetSvg(shown.map(drawnRow), SHEET.width, SHEET.height, named), {
    headers: {
      ...PAGE,
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "X-Robots-Tag": "noindex"
    }
  });
}

import { luminance } from "@grabient/engine/contrast.ts";
import {
  cellAt,
  layoutStops,
  placeMark,
  type StripLayout,
  type StripStop
} from "@grabient/engine/strip.ts";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { announce } from "./announce.ts";
import { copyText } from "./copy.ts";
import { createDone } from "./done.ts";
import { createFlashGuard } from "./flash.ts";
import { t } from "./i18n.ts";
import { watchSize } from "./measure.ts";
import styles from "./StopStrip.module.css";
import { tooltip } from "./Tooltip.tsx";

export type { StripStop };
/** A held keyframe's dot on the strip: where it is along the palette, and its color. */
export interface StripMark {
  t: number;
  paint: string;
}

/* whether a row that scrolls has colors past the strip's start and past its end; none until it is measured, and
   measured again as the strip scrolls and as `shape` changes. The same two edges again are no change, and `shape` is a
   memo, which tells only of a change: a palette of the same length lays out anew and measures nothing */
function createEdges(host: () => HTMLElement, shape: () => string) {
  const [edges, setEdges] = createSignal(
    { less: 0, more: 0 },
    { equals: (was, now) => was.less === now.less && was.more === now.more }
  );
  const read = () => {
    const at = host().scrollLeft;
    const room = host().scrollWidth - host().clientWidth;
    setEdges({ less: at > 1 ? 1 : 0, more: room - at > 1 ? 1 : 0 });
  };
  createEffect(createMemo(shape), () => read());
  return { at: edges, read };
}

/* a chip says Copied only for a copy that happened; a reader who listens hears either result */
function createStripCopy(told: (hex: string) => void) {
  const [copied, mark] = createDone<string>(1100);
  const copy = async (hex: string) => {
    told(hex);
    if (await copyText(hex)) {
      mark(hex);
      announce(t("Copied"));
    } else announce(t("Couldn't copy. Select the text and copy it."));
  };
  return { copied, copy };
}

/* one Tab stop however many colors, on the chip focused last; the arrows walk the colors, Home and End the ends */
function createWalk(host: () => HTMLElement, count: () => number) {
  const [at, setAt] = createSignal(0);
  const current = () => Math.min(at(), Math.max(0, count() - 1));
  const walk = (e: KeyboardEvent) => {
    const i = current();
    const last = count() - 1;
    const j =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? last
          : e.key === "ArrowRight" || e.key === "ArrowDown"
            ? Math.min(last, i + 1)
            : e.key === "ArrowLeft" || e.key === "ArrowUp"
              ? Math.max(0, i - 1)
              : -1;
    if (j < 0) return;
    e.preventDefault();
    setAt(j);
    host().querySelectorAll<HTMLElement>("button")[j]?.focus();
  };
  return { current, set: (i: number) => setAt(i), walk };
}

/* A chip's words: its hex, and as it is copied the word for that, under the hex where the chip itself has no room for
   it. One text either way: a press made before the page is live writes its word in it (features/editor/boot.ts). */
const said = (hex: string, copied: string | null | undefined, told: boolean) =>
  copied !== hex ? hex : told ? `${hex}\n${t("Copied")}` : t("Copied");

/* The palette's stops as one perforated strip: chips fused edge to edge, each hex in black or white, whichever reads,
   the seams and the foot dashed in the paper's color as cuts through to it. Rows and label size come from the engine's
   layoutStops. A press copies a chip's hex. Each step keeps a target's width (--least) on every pointer, since a
   finger's would leave a phone's strip room for eight colors; rows that cannot hold every step at that scroll
   sideways, the strip keeping its height, and an edge with colors past it fades out. A phone's chip too narrow for a
   word across it, as every one of eight is, says what was copied over its neighbors. While a plot or the path reads a
   place (`reading`), the chip nearest it rises 8px out of the strip and nothing else moves. It is a big picture, so
   it paints through the flash guard: a change that would turn a flash back sooner than a quarter second after it
   waits. Left to right in every language, as the gradient runs. */
export function StopStrip(props: {
  stops: readonly StripStop[];
  marks?: readonly StripMark[];
  /** one row whatever the width, at a phone's height */
  short?: boolean;
  /** a row that would run past the strip folds into two at any width, as a narrow panel's does, before it scrolls */
  fold?: boolean;
  /** the strip stands at the screen's foot: its colors run beneath a phone's home indicator */
  inset?: boolean;
  onCopy?: (hex: string) => void;
  /** the place along the gradient being read, 0 to 1 */
  reading?: number | null;
}) {
  let host!: HTMLDivElement;
  const [width, setWidth] = createSignal(900);
  const [least, setLeast] = createSignal(0);
  onSettled(() =>
    watchSize(host, () => {
      setWidth(host.clientWidth || 900);
      setLeast(Number.parseFloat(getComputedStyle(host).getPropertyValue("--least")) || 0);
    })
  );
  const stops = createFlashGuard(
    () => props.stops,
    shown => shown.map(s => luminance(s.hex))
  );
  /* every chip reads the layout, and a hundred stops would lay out hundreds of times an edit without the memo. Rows
     that scroll are laid out at the width they take, in as many rows and at the height they stand at, so the labels
     fit the chips as they stand */
  const lay = createMemo(() => {
    const fold = !!props.fold && stops().length * least() > width();
    const at = layoutStops(stops(), width(), !!props.short && !fold, !!props.short, fold);
    const room = Math.ceil(stops().length / at.rows.length) * least();
    return room > width() ? layoutStops(stops(), room, !at.two, !!props.short, at.two) : at;
  });
  const cols = () => Math.ceil(stops().length / lay().rows.length);
  /* the rows' shape is all that moves an edge */
  const edges = createEdges(
    () => host,
    () =>
      `${width()} ${least()} ${lay()
        .rows.map(row => row.map(c => c.span).join(","))
        .join("|")}`
  );
  /* the chip being read as one key, so a reading that moves within a chip changes nothing */
  const read = createMemo(() => {
    const at = props.reading;
    if (at == null || !stops().length) return "";
    const c = cellAt(lay(), stops().length, at);
    return `${c.row}:${c.cell}`;
  });
  const marksIn = (r: number) =>
    (props.marks ?? [])
      .map(m => ({ ...m, ...placeMark(lay(), stops().length, m.t) }))
      .filter(m => m.row === r);
  const { copied, copy } = createStripCopy(hex => props.onCopy?.(hex));
  const count = () => lay().rows.reduce((n, row) => n + row.length, 0);
  const stop = createWalk(() => host, count);
  const before = (r: number) =>
    lay()
      .rows.slice(0, r)
      .reduce((n, row) => n + row.length, 0);
  return (
    /* biome-ignore lint/a11y/useSemanticElements: a group of presses, each named by what it copies; the chips keep the
       button role, so they are no list items */
    <div
      ref={host}
      class={styles.strip}
      data-two={lay().two ? "" : undefined}
      data-short={props.short ? "" : undefined}
      data-scrolls={cols() * least() > width() ? "" : undefined}
      style={{
        "--sw": `${lay().size}px`,
        "--cols": cols(),
        "--less": String(edges.at().less),
        "--more": String(edges.at().more)
      }}
      dir="ltr"
      role="group"
      aria-label={t("Palette colors")}
      onKeyDown={stop.walk}
      onScroll={edges.read}
    >
      <For each={lay().rows} keyed={false}>
        {(row, r) => (
          <div class={styles.row} data-back={r > 0 ? "" : undefined}>
            <For each={row()} keyed={false}>
              {(cell, i) => {
                const tip = tooltip(() => t("Copy"));
                const lit = () => read() === `${r}:${i}`;
                const told = () =>
                  copied() === cell().hex && (!lay().show || (!!props.short && lay().vertical));
                return (
                  <button
                    ref={tip}
                    type="button"
                    class={styles.chip}
                    data-ink={cell().ink}
                    data-seam={(r > 0 ? i < row().length - 1 : i > 0) ? "" : undefined}
                    data-read={lit() ? "" : undefined}
                    data-inset={props.inset && r === lay().rows.length - 1 ? "" : undefined}
                    data-told={told() ? "" : undefined}
                    style={{
                      "--span": String(cell().span),
                      "--paint": cell().paint,
                      background: cell().paint
                    }}
                    aria-label={t("Copy {hex}", { hex: cell().hex })}
                    tabindex={before(r) + i === stop.current() ? 0 : -1}
                    onFocus={() => stop.set(before(r) + i)}
                    onClick={() => void copy(cell().hex)}
                  >
                    <span
                      class={styles.label}
                      data-vertical={lay().vertical ? "" : undefined}
                      data-hide={lay().show || told() ? undefined : ""}
                    >
                      {said(cell().hex, copied(), told())}
                    </span>
                  </button>
                );
              }}
            </For>
            <For each={marksIn(r)} keyed={false}>
              {m => (
                <i
                  class={styles.mark}
                  style={{ "--x": (m().x / 100).toFixed(4), "--c": m().paint }}
                  aria-hidden="true"
                />
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  );
}

/** A stop of the page's own strip: its hex, and its color on a wide-gamut screen, which the styles take there. */
export interface PageStop {
  hex: string;
  p3: string;
}

/* A run this long or longer may stand in two rows (layoutStops' rule: two of 56px a stop need 640px) */
const TWO_FROM = 12;

/** The strip a palette's page opens with, one from the server on: the same chips, rows and hexes as StopStrip's, at
    whatever width it stands, laid out by the styles alone, as layoutStops lays them out, so nothing in it waits to be
    measured and nothing moves as the page comes to life. From then on layoutStops says the hexes' size itself: a box
    each hex measures itself by costs a phone a few milliseconds of every change. A run long enough for two rows is sent
    in one row and in two, which the styles choose between, until the page is live and keeps the one its width says. Its presses, its
    marks and what it lifts are StopStrip's. It carries the word a copy is told in, for the script that answers a press
    before the page is live. */
export function PageStrip(props: {
  stops: readonly PageStop[];
  marks?: readonly StripMark[];
  /** one row whatever the width, at a phone's height: read once the page is live, and the styles' until then */
  short?: boolean;
  onCopy?: (hex: string) => void;
  /** the place along the gradient being read, 0 to 1 */
  reading?: number | null;
}) {
  let host!: HTMLDivElement;
  const [box, setBox] = createSignal<{ width: number; least: number } | null>(null);
  onSettled(() =>
    watchSize(host, () =>
      setBox({
        width: host.clientWidth || 900,
        least: Number.parseFloat(getComputedStyle(host).getPropertyValue("--least")) || 0
      })
    )
  );
  const stops = createFlashGuard(
    () => props.stops,
    shown => shown.map(s => luminance(s.hex))
  );
  const cells = createMemo(() => stops().map(s => ({ hex: s.hex, paint: s.p3 })));
  /* two rows at this width, or null until it is measured, while both stand and the styles show one */
  const two = createMemo(() => {
    const at = box();
    const units = stops().length;
    if (units < TWO_FROM) return false;
    if (!at) return null;
    if (props.short || at.width < 640 || at.width / units >= 56) return false;
    /* rows that would run past the strip scroll at the width they take, in as many rows */
    return true;
  });
  const oneRow = createMemo(() => layoutStops(cells(), 0, true));
  const twoRows = createMemo(() => layoutStops(cells(), 640));
  const cols = () => Math.ceil(stops().length / (two() ? 2 : 1));
  const scrolls = () => {
    const at = box();
    return !!at && cols() * at.least > at.width;
  };
  /* the hexes as this width draws them: null until it is measured */
  const sized = createMemo(() => {
    const at = box();
    const wide = two();
    return at && wide !== null
      ? layoutStops(cells(), Math.max(at.width, cols() * at.least), !wide, !!props.short, wide)
      : null;
  });
  const edges = createEdges(
    () => host,
    () => `${box()?.width} ${box()?.least} ${stops().length} ${two()}`
  );
  const count = () => (two() ? twoRows() : oneRow()).rows.reduce((n, row) => n + row.length, 0);
  const { copied, copy } = createStripCopy(hex => props.onCopy?.(hex));
  /* a color just copied whose chip has no room for the word across it, on a phone */
  const tells = (hex: string) => {
    const at = sized();
    return copied() === hex && !!at && (!at.show || (!!props.short && at.vertical));
  };
  /* a strip that runs past a phone's edge brings a keyframe held into sight: its last colors stood out of it, and a
     change to them was not seen */
  createEffect(
    () => (scrolls() ? props.marks?.[0]?.t : undefined),
    at => {
      if (at === undefined) return;
      const { x } = placeMark(untrack(oneRow), untrack(stops).length, at);
      const stands = (host.scrollWidth * x) / 100;
      const from = stands - host.scrollLeft;
      if (from > 0 && from < host.clientWidth) return;
      host.scrollTo({ left: stands - host.clientWidth / 2, behavior: "instant" });
    }
  );
  const stop = createWalk(() => host, count);
  const rowsOf = (lay: () => StripLayout) => {
    const read = createMemo(() => {
      const at = props.reading;
      if (at == null || !stops().length) return "";
      const c = cellAt(lay(), stops().length, at);
      return `${c.row}:${c.cell}`;
    });
    const before = (r: number) =>
      lay()
        .rows.slice(0, r)
        .reduce((n, row) => n + row.length, 0);
    const marksIn = (r: number) =>
      (props.marks ?? [])
        .map(m => ({ ...m, ...placeMark(lay(), stops().length, m.t) }))
        .filter(m => m.row === r);
    return (
      <div
        class={styles.variant}
        data-rows={lay().rows.length}
        style={{
          "--narrowest": Math.min(
            ...lay()
              .rows.flat()
              .map(cell => cell.span)
          ),
          "--cols": Math.ceil(stops().length / lay().rows.length)
        }}
      >
        <For each={lay().rows} keyed={false}>
          {(row, r) => (
            <div class={styles.row} data-back={r > 0 ? "" : undefined}>
              <For each={row()} keyed={false}>
                {(cell, i) => (
                  <button
                    ref={tooltip(() => t("Copy"))}
                    type="button"
                    class={styles.chip}
                    data-ink={cell().ink}
                    data-seam={(r > 0 ? i < row().length - 1 : i > 0) ? "" : undefined}
                    data-read={read() === `${r}:${i}` ? "" : undefined}
                    data-told={tells(cell().hex) ? "" : undefined}
                    style={{
                      "--span": String(cell().span),
                      "--hex": cell().hex,
                      "--paint": cell().paint
                    }}
                    aria-label={t("Copy {hex}", { hex: cell().hex })}
                    tabindex={before(r) + i === stop.current() ? 0 : -1}
                    onFocus={() => stop.set(before(r) + i)}
                    onClick={() => void copy(cell().hex)}
                  >
                    <span class={styles.fit}>
                      <span
                        class={styles.label}
                        data-vertical={sized()?.vertical ? "" : undefined}
                        data-hide={sized()?.show === false && !tells(cell().hex) ? "" : undefined}
                      >
                        {said(cell().hex, copied(), tells(cell().hex))}
                      </span>
                    </span>
                  </button>
                )}
              </For>
              <For each={marksIn(r)} keyed={false}>
                {m => (
                  <i
                    class={styles.mark}
                    style={{ "--x": (m().x / 100).toFixed(4), "--c": m().paint }}
                    aria-hidden="true"
                  />
                )}
              </For>
            </div>
          )}
        </For>
      </div>
    );
  };
  return (
    /* biome-ignore lint/a11y/useSemanticElements: a group of presses, each named by what it copies; the chips keep the
       button role, so they are no list items */
    <div
      ref={host}
      class={[styles.strip, styles.still]}
      data-two={two() ? "" : undefined}
      data-short={props.short ? "" : undefined}
      data-measured={two() === null ? undefined : ""}
      data-sized={sized() ? "" : undefined}
      data-scrolls={scrolls() ? "" : undefined}
      style={{
        "--sw": sized() ? `${sized()?.size}px` : undefined,
        "--units": stops().length,
        "--cols": cols(),
        "--less": String(edges.at().less),
        "--more": String(edges.at().more)
      }}
      data-copied={t("Copied")}
      dir="ltr"
      role="group"
      aria-label={t("Palette colors")}
      onKeyDown={stop.walk}
      onScroll={edges.read}
    >
      <Show when={two() !== true}>{rowsOf(oneRow)}</Show>
      <Show when={two() !== false}>{rowsOf(twoRows)}</Show>
    </div>
  );
}

import { children, type Element, For, Show } from "solid-js";
import { Coins, coinHost } from "./Coins.tsx";
import { ContrastGrid, type GridColor } from "./ContrastGrid.tsx";
import { FigurePane } from "./FigurePane.tsx";
import { Icon } from "./Icon.tsx";
import { localHref, t } from "./i18n.ts";
import link from "./link.module.css";
import { type CodeSource, PaletteCode } from "./PaletteCode.tsx";
import styles from "./PaletteSheet.module.css";
import { Text } from "./Text.tsx";

/* The editor's sheet past its name's row, in the parts its frame (PaletteSheet.tsx) keeps a place for: a page draws
   each when its reader comes near it, and none of them moves what stands before it. */

/** The collections that hold the palette, and at the line's end who brought it. */
export function SheetLine(props: {
  /** the collections that hold the palette, each with up to five of its colors and its link's rel; one with no href
      cannot be reached now */
  collections: readonly {
    title: string;
    href?: string;
    rel?: string;
    colors?: readonly string[];
  }[];
  /** who brought the palette to Grabient, in words, at the collections' line's end once the browser hears it */
  credit?: string;
}) {
  return (
    <>
      <Show when={props.collections.length}>
        <nav class={styles.links} aria-label={t("In these collections")}>
          <span class={styles.glyph} aria-hidden="true">
            <Icon name="collection" size={14} />
          </span>
          <For each={props.collections} keyed={false}>
            {c => (
              <span class={[styles.link, coinHost]} data-quiet={c().href ? undefined : ""}>
                <a
                  class={[link.inline, styles.to]}
                  href={c().href ? localHref(c().href) : undefined}
                  rel={c().rel}
                  aria-disabled={c().href ? undefined : "true"}
                  dir="auto"
                >
                  {/* the words in the link's full ink, as every link among words is drawn */}
                  <Text variant="ui" strong truncate>
                    {c().title}
                  </Text>
                </a>
                <Coins colors={c().colors} />
              </span>
            )}
          </For>
        </nav>
      </Show>
      <Show when={props.credit}>
        <span class={styles.credit}>
          <Text variant="ui" truncate>
            {props.credit}
          </Text>
        </span>
      </Show>
    </>
  );
}

/** What the palette's colors call it under a title of other words, and the reader's own words for it. */
export function SheetWords(props: {
  /** what its colors call the palette in the reader's language, under the collections' line, where its title is in
      other words */
  colorName?: string;
  /** the reader's own words for the palette, under that */
  description?: string;
}) {
  return (
    <Show when={props.colorName || props.description}>
      <div class={styles.about}>
        <Show when={props.colorName}>
          <Text variant="lede" as="p">
            {props.colorName}
          </Text>
        </Show>
        <Show when={props.description}>
          <Text variant="lede" as="p" dir="auto">
            {props.description}
          </Text>
        </Show>
      </div>
    </Show>
  );
}

/** The figures: the text that reads on the palette's colors, its path through the color solid, and its code; and under
    them the way to the palette's examples. */
export function SheetFigures(props: {
  /** the palette as text; null where the sheet has no room to show it (a phone's) */
  sources: readonly CodeSource[] | null;
  onCopy?: (id: string, text: string, spelling?: string) => void;
  /** the picture's colors, in order */
  colors: readonly GridColor[];
  /** what copies and saves the contrast as a picture, at its name's end */
  contrastCopies?: Element;
  /** the reader's own text colors, as hex */
  inks?: readonly string[];
  onInks?: (inks: string[]) => void;
  /** the palette's path through the color solid, in its pane (a SolidPane) */
  solid?: Element;
  /** a row under the figures across the sheet's width: the way to the palette's examples */
  examples?: Element;
}) {
  /* a slot is its parent's expression and makes its content anew on every read: each is made once */
  const copies = children(() => props.contrastCopies);
  const solid = children(() => props.solid);
  const examples = children(() => props.examples);
  return (
    <>
      <div class={styles.figures} data-flat={solid() ? undefined : ""}>
        <Show when={props.colors.length}>
          <div class={styles.reads}>
            <FigurePane name={t("Text contrast")} stretch aside={copies()}>
              <div class={styles.readsFit}>
                <ContrastGrid
                  fill
                  colors={props.colors}
                  aria-label={t("Text contrast")}
                  inks={props.inks}
                  onInks={props.onInks}
                />
              </div>
            </FigurePane>
          </div>
        </Show>
        <Show when={solid()}>
          <div class={styles.solid}>
            <div class={styles.solidFit}>{solid()}</div>
          </div>
        </Show>
        <div class={styles.code}>
          <div class={styles.codeFit}>
            <div class={styles.codeIn}>
              <Show when={props.sources}>
                {sources => (
                  <PaletteCode fill sources={sources()} initial="seed" onCopy={props.onCopy} />
                )}
              </Show>
            </div>
          </div>
        </div>
      </div>
      <Show when={examples()}>
        <div class={styles.examples}>{examples()}</div>
      </Show>
    </>
  );
}

/** The palettes like this one under their row, then the site's footer. */
export function SheetList(props: {
  /** the order of the palettes like this one, at the start of their row */
  order?: Element;
  /** the selection's press, at the row's end; a phone floats its own */
  selection?: Element;
  /** the palettes like this one, as the page draws them */
  children?: Element;
  /** the site's footer */
  foot?: Element;
  /** the page's picture is out of sight: the palettes are on glass */
  clear?: boolean;
}) {
  const order = children(() => props.order);
  const selection = children(() => props.selection);
  const foot = children(() => props.foot);
  return (
    <div
      class={[styles.bleed, styles.rest]}
      data-clear={props.clear ? "" : undefined}
      data-footed={foot() ? "" : undefined}
    >
      <div class={styles.list}>
        <Show when={order() || selection()}>
          <div class={styles.row}>
            <Show when={order()}>
              <div class={styles.track}>{order()}</div>
            </Show>
            <Show when={selection()}>
              <div class={styles.end}>{selection()}</div>
            </Show>
          </div>
        </Show>
        {props.children}
      </div>
      {foot()}
    </div>
  );
}

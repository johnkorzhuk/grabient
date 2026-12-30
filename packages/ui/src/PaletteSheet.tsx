import { children, createUniqueId, type Element, onSettled, Show } from "solid-js";
import { t } from "./i18n.ts";
import styles from "./PaletteSheet.module.css";
import { Rule } from "./Rule.tsx";
import { Text } from "./Text.tsx";

/** How far under the sheet's top its name's row ends, as it stands now. */
export const bandOf = (sheet: HTMLElement) =>
  sheet.querySelector("[id]")!.parentElement!.getBoundingClientRect().bottom -
  sheet.getBoundingClientRect().top;

/* The editor's sheet: what a reader scrolls beside the side that keeps the controls in the window, under the picture
   and its strip. Its head is the palette's name, the row that shows under the first screen at rest, with the palette's
   own presses at the line's end (away while the picture carries them); under it a line kept for the collections that
   hold the palette, there or not, so one coming or going moves nothing, ending with who brought the palette to
   Grabient; and under a title of other words, what its colors call it, with the reader's own words for it. Then its
   figures as panes of one frame, each given the shape of what it draws: the text that reads on its colors, its path
   through the color solid, and its code. On a large screen the three stand in a row; where the code has no room beside
   the path it goes under; on a phone they stand one under another and there is no code. Under them, the way to the
   palette's examples. Then, past a rule, the palettes like this one as a list draws them, and the site's footer. Its
   own matter is on solid paper; the palettes are on paper while the picture may stand behind them and on glass once it
   is out of sight (`clear`), so a lit card's light shows in the water.

   The sheet is made in two parts. What stands here is its frame and its head's first line, which the server draws with
   the page's first screen and nothing draws again; the rest (PaletteSheetParts.tsx) is code of its own that a page
   loads later and hands in as the slots below, each into the place kept for it. */
export function PaletteSheet(props: {
  /** the palette's title, the page's name: a written one reads in its author's direction */
  title: Element;
  /** the title's element where the document has another heading for now: a heading once nothing is said */
  titleAs?: "div";
  /** the palette's own presses: its heart, its place in the selection */
  actions?: Element;
  /** the first screen stands and the picture carries those presses: the sheet's are away */
  resting?: boolean;
  /** the collections' line, whose place is kept while nothing is handed in (SheetLine) */
  line?: Element;
  /** the words under it (SheetWords) */
  words?: Element;
  /** the figures as panes of one frame, and the way to the palette's examples under them (SheetFigures) */
  figures?: Element;
  /** the palettes like this one and the site's footer, on a ground of their own (SheetList) */
  children?: Element;
  /** how far under the sheet's top the name's row ends: what the page shows under its first screen */
  onBand?: (height: number) => void;
  ref?: (el: HTMLElement) => void;
}) {
  const titleId = createUniqueId();
  let sheet!: HTMLElement;
  let name!: HTMLDivElement;
  /* a slot is its parent's expression and makes its content anew on every read: each is made once */
  const actions = children(() => props.actions);
  /* A long name takes a second line and its row grows: the page is told, so its first screen ends on the row. It is
     told at once as the sheet mounts, so the first screen is right in its first frame, and from then on in the frame
     after the row changes, since the page lays itself out by the answer and a layout inside an observer's own
     callback is an error the browser reports. */
  onSettled(() => {
    const tell = props.onBand;
    if (!tell) return;
    const read = () => tell(bandOf(sheet));
    read();
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        read();
      });
    });
    sizes.observe(name);
    return () => {
      sizes.disconnect();
      cancelAnimationFrame(frame);
    };
  });
  return (
    <section
      ref={el => {
        sheet = el;
        props.ref?.(el);
      }}
      class={styles.sheet}
      aria-labelledby={titleId}
    >
      <div class={[styles.bleed, styles.top]}>
        <div class={styles.head}>
          <div ref={name} class={styles.name}>
            <Text variant="title" as={props.titleAs} id={titleId} dir="auto">
              {props.title}
            </Text>
          </div>
          <Show when={actions()}>
            <div
              class={styles.takes}
              data-away={props.resting ? "" : undefined}
              inert={props.resting}
            >
              {/* biome-ignore lint/a11y/useSemanticElements: the palette's presses, which a fieldset would box */}
              <div class={styles.actions} role="group" aria-label={t("Palette actions")}>
                {actions()}
              </div>
            </div>
          </Show>
          <div class={styles.line}>{props.line}</div>
          {props.words}
        </div>
        {props.figures}
        <div class={styles.rule}>
          <Rule />
        </div>
      </div>
      {props.children}
    </section>
  );
}

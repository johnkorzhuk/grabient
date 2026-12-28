import { COLOR_KINDS, type ColorKind } from "@grabient/engine/css.ts";
import type { ColorKin } from "@grabient/engine/kin.ts";
import { namedColor } from "@grabient/engine/named-colors.ts";
import { t } from "@grabient/i18n";
import { afterDrawn } from "@grabient/ui/drawn.ts";
import { Segmented } from "@grabient/ui/Segmented.tsx";
import spelled from "@grabient/ui/spelled.module.css";
import { Text } from "@grabient/ui/Text.tsx";
import { isServer } from "@solidjs/web";
import {
  createEffect,
  createMemo,
  createSignal,
  isHydrating,
  onSettled,
  Show,
  untrack
} from "solid-js";
import { codeFormat, setColorFormat } from "../../lib/color-format.ts";
import type { ListView } from "../list/appearance.ts";
import styles from "./colors.module.css";
import { copyNamed, holdStrip, pressStrip, spellStrips, walkStrips } from "./strips.ts";
import type { Strip } from "./strips-draw.ts";
import { type Drawing, drawing, loadDrawing, loadKin } from "./strips-load.ts";
import type { CollectionDocument, CollectionItem } from "./types.ts";

/* A public collection's colors, under its cards: every palette as a strip of its colors, each a bar with its code, and
   before them, on a collection of one color, that color's shades and the colors that go with it, the same way. One
   control says how the codes are written, for all of them: it is the site's own Color format (lib/color-format.ts) and
   not a second one, so a choice made here is the one Settings shows, the heading's code follows and copied CSS is
   written in.

   A color has no page of its own beside its collection's (John, 22 Nov 2026, of a page per color: "if we can make it
   work then maybe its worth pursuing", and of its shades on staging: "if its just collections your adding go ahead").

   What the colors are is worked out in one place for the page, its sheet and its files: a palette's by engine/listed.ts,
   the one color's kin by the server (server/collections/color.ts). The server writes the strips, in hex, which is what
   a search and an agent read; the browser keeps them as they were sent, works nothing out as the page starts, and draws
   a list anew only once what it shows has changed (strips-draw.ts, which loads for that). */

/** What the palettes' list is headed: the codes a search asks for as the server writes them, and else the spelling the
    reader chose, by its own name in every language. */
function codesIn(kind: ColorKind): string {
  if (kind === "hex") return t("Hex codes");
  return t("{format} codes", { format: COLOR_KINDS.find(([k]) => k === kind)![1] });
}
/** The one Color format control: which spelling every code is shown and copied in. A press on the one shown is a choice
    too: until a reader makes one, codes are shown in hex and copied CSS is OKLCH, and from then on both are the one. */
function Format() {
  return (
    <span class={spelled.spelled} data-as={codeFormat()}>
      <Segmented
        size="sm"
        aria-label={t("Color format")}
        value={codeFormat()}
        options={COLOR_KINDS.map(([value, label]) => ({ value, label }))}
        onChange={value => setColorFormat(value as ColorKind)}
      />
    </span>
  );
}

/** One list of strips under its heading. */
function List(props: {
  id: string;
  heading: string;
  /** the control, at the first list's head */
  format?: boolean;
  /** a color's kin: its shades as a ramp, and the sets that go with it under them */
  kin?: boolean;
  /** what the list shows, worked out only when it is drawn */
  strips: (draw: Drawing) => readonly Strip[];
  /** what that is worked out from: the list is drawn anew once any of it changes */
  from: () => unknown;
}) {
  /* sent by the server, the list stands as it came */
  const sent = !isServer && untrack(isHydrating);
  let list!: HTMLOListElement;
  const html = (draw: Drawing) =>
    untrack(() => draw.stripsHtml(props.strips(draw), codeFormat(), copyNamed(), styles));
  /* drawn anew once the code is here and the page still shows the list, off the press that changed it; where the code
     does not come, the list stands as it was */
  const redraw = () => {
    let shown = true;
    const wait = afterDrawn(
      () =>
        void loadDrawing().then(
          draw => {
            if (shown) draw.drawStrips(list, html(draw));
          },
          () => {}
        )
    );
    return () => {
      shown = false;
      wait();
    };
  };
  createEffect(() => props.from(), redraw, { defer: true });
  /* a page the browser drew before the code came fills in as it comes */
  onSettled(() => (sent || drawing() ? undefined : redraw()));
  createEffect(codeFormat, kind => spellStrips(list, kind), { defer: true });
  const written = () => {
    const draw = drawing();
    return draw && html(draw);
  };
  return (
    <section class={styles.list} aria-labelledby={props.id}>
      <div class={styles.head}>
        <span class={spelled.spelled} data-as={props.kin ? undefined : codeFormat()}>
          <Text variant="h2" as="h2" id={props.id}>
            {props.heading}
          </Text>
        </span>
        <Show when={props.format}>
          <Format />
        </Show>
      </div>
      <ol
        ref={list}
        class={[styles.strips, spelled.spelled, { [styles.kin]: props.kin }]}
        data-as={codeFormat()}
        style={{ "--copied": JSON.stringify(t("Copied")) }}
        onClick={e => void pressStrip(e)}
        onKeyDown={walkStrips}
        onFocusIn={holdStrip}
        innerHTML={sent ? undefined : written()}
      />
    </section>
  );
}

export function Colors(props: {
  /** the collection's address, which may name one color */
  slug: string;
  /** the palettes, in the page's order */
  items: readonly CollectionItem[];
  /** the collection as its public read brought it */
  read?: CollectionDocument | null;
  view: ListView;
}) {
  /* the one color's shades and matches come with the public read. A page drawn without it, an owner's from the account's
     own copy, works out the same for itself once it stands */
  const [made, make] = createSignal<ColorKin[]>();
  const kin = () => props.read?.color?.related ?? made();
  onSettled(() => {
    const color = kin() ? null : namedColor(props.slug);
    if (color) void loadKin(color.hex).then(make, () => {});
  });
  /* the view by its words: a change in the address that is none of the view's draws no list anew */
  const view = createMemo(() => JSON.stringify(props.view));
  return (
    <div class={styles.colors} style={{ "--n": String(props.items.length) }}>
      <Show when={kin()}>
        {kin => (
          <List
            id="collection-kin"
            heading={t("Shades and matching colors")}
            format
            kin
            strips={draw => draw.kinStrips(kin(), props.view)}
            from={() => [kin(), view()]}
          />
        )}
      </Show>
      <List
        id="collection-codes"
        heading={codesIn(codeFormat())}
        format={!kin()}
        strips={draw => draw.paletteStrips(props.items, props.read, props.view)}
        from={() => [props.items, view()]}
      />
    </div>
  );
}

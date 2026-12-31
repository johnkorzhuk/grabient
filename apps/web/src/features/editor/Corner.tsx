import { gradientCss } from "@grabient/engine/css.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import type { Style } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import {
  APPEARANCE_OPTIONS,
  Appearance,
  type AppearanceProps,
  styleLabel
} from "@grabient/ui/Appearance.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { createEffect, createMemo, createSignal } from "solid-js";
import type { Opened, SeedPage } from "./address.ts";
import styles from "./Corner.module.css";
import type { Paint, PaletteEditor } from "./editor.ts";
import { keyOf } from "./keys.ts";

/** The side's panel: shown or put away. */
export interface Panel {
  open: () => boolean;
  toggle: () => void;
}
/** The open palette's page: its editor, the one home of the palette and its look, and its panel. */
export interface Home {
  editor: PaletteEditor;
  panel: Panel;
}

/** What the corner reads of a palette and how it is drawn. */
interface Look {
  K: () => number;
  steps: () => number;
  style: () => Style;
  angle: () => number;
  /** what the reader has set since the page opened */
  opened: () => Pick<Opened, "set">;
  stops: () => readonly Paint[];
}

/** The palette as its address draws it, read as its editor is (editor.ts): what the corner says until the editor is
    open, on the server and as the page starts. */
function addressed({ palette, view }: SeedPage): Look {
  const stops = createMemo(() => sampleStops(palette, view.steps));
  return {
    K: () => palette.anchors.length,
    steps: () => view.steps,
    style: () => view.style,
    angle: () => view.angle,
    opened: () => ({ set: { style: false, steps: false, angle: false } }),
    stops
  };
}

/** The header's corner on a palette's page: the press that puts the side away and brings it back, named for what it
    does now, and how the palette is drawn. It reads As saved with no tile chosen and Steps and Angle on Auto until the
    reader sets one; a style, steps or an angle set here is the reader's, and goes for every palette the page draws.
    Before the page's editor is open, on the server and as the page starts, the same presses say what the address does,
    and the editor's coming changes them in place. */
export function Corner(props: { home: Home | null; page?: SeedPage }) {
  const before = createMemo(() => (props.page ? addressed(props.page) : null));
  /* the open editor's, else the address's; as it was last while the page is on its way out */
  const e = createMemo<Look>(was => props.home?.editor ?? before() ?? was!);
  const [open, setOpen] = createSignal(false);
  /* what is pressed here before the editor is open waits for it: the header is live a moment sooner */
  const waiting: ((home: Home) => void)[] = [];
  const press = (does: (home: Home) => void) => {
    if (props.home) does(props.home);
    else waiting.push(does);
  };
  createEffect(
    () => props.home,
    home => {
      if (home) for (const does of waiting.splice(0)) does(home);
    }
  );
  const letPeekGo = () => props.home?.editor.clearPeek();
  const paint = () =>
    e()
      .stops()
      .map(s => s.paint ?? s.hex);
  const paintIn = (style: Style) => gradientCss(paint(), style, e().angle());
  const set = () => e().opened().set;
  const summary = () =>
    [
      ...(set().steps
        ? [t("{count, plural, one {# step} other {# steps}}", { count: e().steps() })]
        : []),
      ...(set().angle ? [`${e().angle()}°`] : [])
    ].join(" · ");
  /* the menu's settings as one object whose parts are read as the menu reads them: the menu stays made while it is put
     away, and each part follows an edit of its own alone */
  const menu: Omit<AppearanceProps, "floating" | "away"> = {
    options: APPEARANCE_OPTIONS,
    auto: true,
    get style() {
      return set().style ? e().style() : "auto";
    },
    get steps() {
      return set().steps ? e().steps() : "auto";
    },
    get angle() {
      return set().angle ? e().angle() : "auto";
    },
    get stepsMin() {
      return Math.max(3, e().K());
    },
    bg: paintIn,
    onStyle: style =>
      press(({ editor }) => {
        editor.clearPeek();
        if (style === "auto") editor.letViewGo("style");
        else editor.setStyle(style);
      }),
    onSteps: v =>
      press(({ editor }) => (v === "auto" ? editor.letViewGo("steps") : editor.setSteps(v))),
    onAngle: v =>
      press(({ editor }) => (v === "auto" ? editor.letViewGo("angle") : editor.setAngle(v))),
    onPeek: style => props.home?.editor.peekStyle(style),
    get onReset() {
      return set().style || set().steps || set().angle
        ? () =>
            press(({ editor }) => {
              editor.clearPeek();
              editor.letViewGo();
            })
        : undefined;
    },
    onClose: () => {
      letPeekGo();
      setOpen(false);
    }
  };
  const panelName = () =>
    t((props.home?.panel.open() ?? true) ? msg("Hide panel") : msg("Show panel"));
  return (
    <>
      <span class={styles.desk}>
        <Button
          icon
          size="lg"
          turns
          aria-label={panelName()}
          tip={`${panelName()} · ${keyOf("panel")}`}
          onClick={() => press(home => home.panel.toggle())}
        >
          <Icon name="panel" size={15} />
        </Button>
      </span>
      <Appearance
        swatch={paintIn(e().style())}
        label={styleLabel(set().style ? e().style() : "auto")}
        summary={summary()}
        open={open()}
        onToggle={() => {
          letPeekGo();
          setOpen(!open());
        }}
        menu={menu}
      />
    </>
  );
}

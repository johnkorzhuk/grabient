import { gradientCss } from "@grabient/engine/css.ts";
import { msg, t } from "@grabient/i18n";
import {
  APPEARANCE_OPTIONS,
  Appearance,
  type AppearanceProps,
  styleLabel
} from "@grabient/ui/Appearance.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { createSignal } from "solid-js";
import styles from "./Corner.module.css";
import type { PaletteEditor } from "./editor.ts";
import { keyOf } from "./keys.ts";

/** The side's panel: shown or put away. */
export interface Panel {
  open: () => boolean;
  toggle: () => void;
}

/** The header's corner on a palette's page: the press that puts the side away and brings it back, named for what it
    does now, and how the palette is drawn. It reads As saved with no tile chosen and Steps and Angle on Auto until the
    reader sets one; a style, steps or an angle set here is the reader's, and goes for every palette the page draws. */
export function Corner(props: { editor: PaletteEditor; panel: Panel }) {
  const e = props.editor;
  const [open, setOpen] = createSignal(false);
  const paint = () => e.stops().map(s => s.paint ?? s.hex);
  const set = () => e.opened().set;
  const summary = () =>
    [
      ...(set().steps
        ? [t("{count, plural, one {# step} other {# steps}}", { count: e.steps() })]
        : []),
      ...(set().angle ? [`${e.angle()}°`] : [])
    ].join(" · ");
  /* the menu's settings as one object whose parts are read as the menu reads them: the menu stays made while it is put
     away, and each part follows an edit of its own alone */
  const menu: Omit<AppearanceProps, "floating" | "away"> = {
    options: APPEARANCE_OPTIONS,
    auto: true,
    get style() {
      return set().style ? e.style() : "auto";
    },
    get steps() {
      return set().steps ? e.steps() : "auto";
    },
    get angle() {
      return set().angle ? e.angle() : "auto";
    },
    get stepsMin() {
      return Math.max(3, e.K());
    },
    bg: style => gradientCss(paint(), style, e.angle()),
    onStyle: style => {
      e.clearPeek();
      if (style === "auto") e.letViewGo("style");
      else e.setStyle(style);
    },
    onSteps: v => (v === "auto" ? e.letViewGo("steps") : e.setSteps(v)),
    onAngle: v => (v === "auto" ? e.letViewGo("angle") : e.setAngle(v)),
    onPeek: style => e.peekStyle(style),
    get onReset() {
      return set().style || set().steps || set().angle
        ? () => {
            e.clearPeek();
            e.letViewGo();
          }
        : undefined;
    },
    onClose: () => {
      e.clearPeek();
      setOpen(false);
    }
  };
  const panelName = () => t(props.panel.open() ? msg("Hide panel") : msg("Show panel"));
  return (
    <>
      <span class={styles.desk}>
        <Button
          icon
          size="lg"
          turns
          aria-label={panelName()}
          tip={`${panelName()} · ${keyOf("panel")}`}
          onClick={props.panel.toggle}
        >
          <Icon name="panel" size={15} />
        </Button>
      </span>
      <Appearance
        swatch={gradientCss(paint(), e.style(), e.angle())}
        label={styleLabel(set().style ? e.style() : "auto")}
        summary={summary()}
        open={open()}
        onToggle={() => {
          e.clearPeek();
          setOpen(!open());
        }}
        menu={menu}
      />
    </>
  );
}

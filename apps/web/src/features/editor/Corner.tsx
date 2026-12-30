import { gradientCss } from "@grabient/engine/css.ts";
import {
  blobStillKey,
  EFFECT_KINDS,
  EFFECTS,
  type EffectKind,
  fxLookOf,
  fxStillKey,
  isVectorKind,
  type VectorKind
} from "@grabient/engine/effect.ts";
import { glassColors } from "@grabient/engine/glass-colors.ts";
import type { Style } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import {
  APPEARANCE_OPTIONS,
  Appearance,
  type AppearanceProps,
  type ExtraTile,
  styleLabel
} from "@grabient/ui/Appearance.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { createSignal, Loading, lazy, Show } from "solid-js";
import { pictureCss, pictureOf } from "../../lib/picture.ts";
import { loadSoft } from "../../lib/soft-load.ts";
import styles from "./Corner.module.css";
import type { PaletteEditor } from "./editor.ts";
import { effectLabel, effectSummary } from "./effect-page.ts";
import { shapeOf } from "./effects.ts";
import { GlassArt } from "./GlassArt.tsx";
import { loadStill } from "./glass-draw.ts";
import { keyOf } from "./keys.ts";

/** The side's panel: shown or put away. */
export interface Panel {
  open: () => boolean;
  toggle: () => void;
}

/** The header's corner on a palette's page: the press that puts the side away and brings it back, named for what it
    does now, and how the palette is drawn. While an effect plays it reads the effect's name, its tile chosen and its
    fields in Steps and Angle's place (the glass keeps Angle); otherwise As saved with no tile chosen and Steps and
    Angle on Auto until the reader sets one. A style, steps, an angle or an effect set here is the reader's, and goes
    for every palette the page draws; each keeps its settings while another shows, and Reset gives the page back as it
    opened. */
/* the effects' fields and the blob's picture come with the menu or the blob, never with the editor's first load */
const BlobArt = lazy(() => import("./BlobArt.tsx").then(m => ({ default: m.BlobArt })));
const FxArt = lazy(() => import("./FxArt.tsx").then(m => ({ default: m.FxArt })));
const BlobFields = lazy(() => import("./BlobControls.tsx").then(m => ({ default: m.BlobFields })));
const EffectFields = lazy(() =>
  import("./GlassControls.tsx").then(m => ({ default: m.EffectFields }))
);

export function Corner(props: { editor: PaletteEditor; panel: Panel }) {
  const e = props.editor;
  const fx = e.effects;
  const [open, setOpen] = createSignal(false);
  const paint = () => e.stops().map(s => s.paint ?? s.hex);
  /* the palette in a style with the page's soft and grain: the header's swatch and a style's tile */
  const paintIn = (style: Style) =>
    e.soft() || e.grain()
      ? pictureCss(
          pictureOf(e.stopsTaken(), { style, soft: e.soft(), grain: e.grain() }, e.wide()),
          e.angleIn(null)
        )
      : gradientCss(paint(), style, e.angleIn(null));
  const set = () => e.opened().set;
  const summary = () =>
    [
      ...(set().steps
        ? [t("{count, plural, one {# step} other {# steps}}", { count: e.steps() })]
        : []),
      ...(set().angle ? [`${e.angle()}°`] : []),
      ...(e.soft() ? [t("Soft {value}", { value: e.soft() })] : []),
      ...(e.grain() ? [t("Grain {value}", { value: e.grain() })] : [])
    ].join(" · ");
  /* the button's name and what it adds: the effect playing, otherwise the style */
  const label = () => {
    const kind = fx.kind();
    return kind ? effectLabel(kind) : styleLabel(set().style ? e.style() : "auto");
  };
  const said = () => {
    const kind = fx.kind();
    /* the blob has no angle and no soft */
    return kind
      ? [
          effectSummary(
            fx.settings(kind),
            kind !== "blob" && set().angle ? e.angle() : null,
            fx.settings(kind).look
          ),
          ...(e.softIn(kind) ? [t("Soft {value}", { value: e.softIn(kind) })] : []),
          ...(e.grain() ? [t("Grain {value}", { value: e.grain() })] : [])
        ].join(" · ")
      : summary();
  };
  const colors = () => glassColors(e.palette());
  /* the blob as it would play: its shape the palette's own suggestion until one is set */
  const blob = () => {
    const s = fx.settings("blob");
    return s.look.shape === null ? { ...s, look: { ...s.look, shape: shapeOf(e.seed()) } } : s;
  };
  /* the effects' pictures: the glass's swatch, the page's own unless its reader chose otherwise, is made once, and
     every other's as it shows */
  const glassShape = () => fx.settings("glass").look.shape;
  const glassSwatch = (
    <GlassArt colors={colors()} angle={e.angleIn("glass")} shape={glassShape()} />
  );
  /* while the blob's picture loads, the server's still stands in its place, as on the first screen (EditorCorner.tsx) */
  const blobHeld = () => (
    <span class={styles.swatchStill} data-blob-still={blobStillKey(e.seed(), blob().look)} />
  );
  const blobSwatch = () => (
    <Loading fallback={blobHeld()}>
      <BlobArt palette={e.palette()} settings={blob()} />
    </Loading>
  );
  /* a vector effect's picture (EFFECT_KINDS): its still, the server's where the head holds it, as the first
     screen's swatch was (EditorCorner.tsx) */
  const fxArt = (kind: VectorKind) => (
    <Loading
      fallback={
        <span
          class={styles.swatchStill}
          data-fx-still={fxStillKey(
            kind,
            e.seed(),
            fxLookOf(fx.settings(kind).look, e.angleIn(kind))
          )}
        />
      }
    >
      <FxArt
        kind={kind}
        palette={e.palette()}
        angle={e.angleIn(kind)}
        shape={fx.settings(kind).look.shape}
        steps={fx.settings(kind).look.steps}
        zoom={fx.settings(kind).look.zoom}
        path={fx.settings(kind).look.path}
        bg={fx.settings(kind).look.bg}
      />
    </Loading>
  );
  /* the menu's tiles make their pictures as it is drawn open (Appearance.tsx), as a list's do: made with the corner,
     each asked for its still's code with the editor's start and drew one unseen after every edit */
  const fxTile = (kind: VectorKind, label: string): ExtraTile => ({
    key: kind,
    label,
    get art() {
      return fxArt(kind);
    },
    get chosen() {
      return fx.kind() === kind;
    },
    onChoose: () => {
      e.clearPeek();
      fx.choose(kind);
    },
    onPeek: () => e.peekEffect(kind)
  });
  const extras: readonly ExtraTile[] = [
    {
      key: "glass",
      label: t("Fluted glass"),
      get art() {
        return <GlassArt colors={colors()} angle={e.angleIn("glass")} shape={glassShape()} />;
      },
      get chosen() {
        return fx.kind() === "glass";
      },
      onChoose: () => {
        e.clearPeek();
        fx.choose("glass");
      },
      onPeek: () => e.peekEffect("glass")
    },
    {
      key: "blob",
      label: t("Blob"),
      get art() {
        return (
          <Loading>
            <BlobArt palette={e.palette()} settings={blob()} />
          </Loading>
        );
      },
      get chosen() {
        return fx.kind() === "blob";
      },
      onChoose: () => {
        e.clearPeek();
        fx.choose("blob");
      },
      onPeek: () => e.peekEffect("blob")
    },
    /* every vector effect's tile, as EFFECT_KINDS names them, in EFFECTS' order */
    ...EFFECTS.filter(isVectorKind).map(kind => fxTile(kind, effectLabel(kind)))
  ];
  /* the Soft field, aside while the blob plays, which takes none: the reader's soft is kept for the others */
  const softField = () => {
    const kind = fx.kind();
    return kind && !EFFECT_KINDS[kind].soft ? null : e.soft();
  };
  /* the fields of the effect playing: the glass's where none plays (the menu opens on the glass's) */
  const fieldsKind = (): EffectKind => fx.kind() ?? "glass";
  const fields = (
    <Loading>
      <Show
        when={fieldsKind() === "blob"}
        fallback={<EffectFields editor={e} kind={fieldsKind()} />}
      >
        <BlobFields editor={e} />
      </Show>
    </Loading>
  );
  /* the menu's settings as one object whose parts are read as the menu reads them (list/ListAppearance.tsx): the menu
     stays made while it is put away, and each part follows an edit of its own alone */
  const menu: Omit<AppearanceProps, "floating" | "away"> = {
    options: APPEARANCE_OPTIONS,
    auto: true,
    get style() {
      return !fx.kind() && set().style ? e.style() : "auto";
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
    bg: paintIn,
    get soft() {
      return softField();
    },
    get grain() {
      return e.grain();
    },
    onSoft: v => e.setSoft(v),
    onGrain: v => e.setGrain(v),
    onStyle: style => {
      e.clearPeek();
      fx.choose(null);
      if (style === "auto") e.letViewGo("style");
      else e.setStyle(style);
    },
    onSteps: v => (v === "auto" ? e.letViewGo("steps") : e.setSteps(v)),
    onAngle: v => (v === "auto" ? e.letViewGo("angle") : e.setAngle(v)),
    onPeek: style => e.peekStyle(style),
    get onReset() {
      return set().style || set().steps || set().angle || fx.changed() || e.finishChanged()
        ? () => {
            e.clearPeek();
            e.letViewGo();
          }
        : undefined;
    },
    extras,
    extraFields: fields,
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
        swatch={fx.kind() ? "transparent" : paintIn(e.style())}
        swatchArt={
          fx.kind() === "glass"
            ? glassSwatch
            : fx.kind() === "blob"
              ? blobSwatch()
              : isVectorKind(fx.kind())
                ? fxArt(fx.kind() as VectorKind)
                : undefined
        }
        label={label()}
        summary={said()}
        open={open()}
        onToggle={() => {
          e.clearPeek();
          setOpen(!open());
        }}
        onReach={() => {
          /* an effect's tile may be pressed: its still's code comes first, and the effects' fields */
          void loadStill();
          void import("./blob-draw.ts").then(m => m.loadBlob());
          void import("./fx-draw.ts").then(m => m.loadFx());
          void EffectFields.preload();
          /* and the blur, for the Soft field */
          void loadSoft().catch(() => {});
        }}
        menu={menu}
      />
    </>
  );
}

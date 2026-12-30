import type { Palette } from "@grabient/engine";
import { gradientCss } from "@grabient/engine/css.ts";
import { type Stop, sampleStops } from "@grabient/engine/curve.ts";
import {
  blobShapeOf,
  blobStillKey,
  EFFECT_KINDS,
  EFFECT_LOOK,
  EFFECT_PLAY,
  EFFECTS,
  type EffectKind,
  type EffectSettings,
  effectAutoAngle,
  fxLookOf,
  fxStillKey
} from "@grabient/engine/effect.ts";
import { glassColors, glassStillKey } from "@grabient/engine/glass-colors.ts";
import type { Style } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import {
  APPEARANCE_OPTIONS,
  Appearance,
  AppearanceButton,
  type AppearanceProps,
  type ExtraTile,
  styleLabel
} from "@grabient/ui/Appearance.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { createLive } from "@grabient/ui/live.ts";
import {
  createEffect,
  createMemo,
  createSignal,
  type Element,
  Loading,
  Show,
  untrack
} from "solid-js";
import { pictureCss, pictureOf } from "../../lib/picture.ts";
import { loadSoft } from "../../lib/soft-load.ts";
import type { Opened, SeedPage } from "./address.ts";
import styles from "./Corner.module.css";
import type { Paint, PaletteEditor } from "./editor.ts";
import { effectLabel, effectSummary } from "./effect-page.ts";
import { keyOf } from "./keys.ts";
import type { MENU_PARTS } from "./menu-parts.ts";

/** The side's panel: shown or put away. */
export interface Panel {
  open: () => boolean;
  toggle: () => void;
}
/** The open palette's page: its editor, the one home of the palette and its look, its panel, and what the effects'
    pictures and fields are drawn with. */
export interface Home {
  editor: PaletteEditor;
  panel: Panel;
  parts: typeof MENU_PARTS;
}

/** What the corner reads of a palette and how it is drawn. */
interface Look {
  palette: () => Palette;
  seed: () => string;
  K: () => number;
  steps: () => number;
  style: () => Style;
  /** what the reader has set since the page opened */
  opened: () => Pick<Opened, "set">;
  soft: () => number;
  softIn: (kind: EffectKind | null) => number;
  grain: () => number;
  angle: () => number;
  angleIn: (kind: EffectKind | null) => number;
  stops: () => readonly Paint[];
  stopsTaken: () => readonly Stop[];
  wide: () => boolean;
  effects: {
    kind: () => EffectKind | null;
    settings: (kind: EffectKind) => EffectSettings;
  };
}

const AS_DESIGNED: EffectSettings = { ...EFFECT_PLAY, look: EFFECT_LOOK };
/** The palette as its address draws it, read as its editor is (editor.ts): what the corner says until the editor is
    open, on the server and as the page starts. An address that names no style plays the reader's own choice, which the
    server cannot know: the glass, until the browser says it chose otherwise (`chosen`). */
function addressed(page: SeedPage, chosen: () => EffectKind | null): Look {
  const { palette, seed, view } = page;
  const named = page.effect ?? null;
  const stops = createMemo(() => sampleStops(palette, view.steps));
  /* an angle an address names of an effect that stands upright is the reader's (editor.ts openedOf) */
  const turned = !!named && view.angle !== effectAutoAngle(named.kind, view.angle);
  const angleIn = (kind: EffectKind | null) =>
    turned || !kind ? view.angle : effectAutoAngle(kind, view.angle);
  const kind = () => (named ? named.kind : page.styled ? null : chosen());
  return {
    palette: () => palette,
    seed: () => seed,
    K: () => palette.anchors.length,
    steps: () => view.steps,
    style: () => view.style,
    opened: () => ({ set: { style: false, steps: false, angle: turned } }),
    soft: () => view.soft ?? 0,
    softIn: k => (k && !EFFECT_KINDS[k].soft ? 0 : (view.soft ?? 0)),
    grain: () => view.grain ?? 0,
    angle: () => angleIn(kind()),
    angleIn,
    stops,
    stopsTaken: stops,
    wide: () => false,
    effects: { kind, settings: k => (named?.kind === k ? named : AS_DESIGNED) }
  };
}

/** The header's corner on a palette's page: the press that puts the side away and brings it back, named for what it
    does now, and how the palette is drawn. While an effect plays it reads the effect's name, its tile chosen and its
    fields in Steps and Angle's place (the glass keeps Angle); otherwise As saved with no tile chosen and Steps and
    Angle on Auto until the reader sets one. A style, steps, an angle or an effect set here is the reader's, and goes
    for every palette the page draws; each keeps its settings while another shows, and Reset gives the page back as it
    opened.
    Before the page's editor is open, on the server and as the page starts, the same presses say what the address does,
    and the editor's coming changes them in place. Where the address names no style the server cannot say which look
    this browser chose: the button says the glass, and beside it stands another that says the gradient, for a browser
    that chose otherwise, the styles choosing one before the first paint (effect-page.ts marks <html>). Once the header
    is live the first says it alone. The other stays a moment, unseen: a press made before the app started is made again
    on the button that had it, and one that has left the page answers none. */
export function Corner(props: { home: Home | null; page?: SeedPage }) {
  const live = createLive();
  /* the choice as the mark on <html> says it, which a page's own script set before the first paint */
  const chosen = () =>
    live() && document.documentElement.dataset.glass === "off" ? null : ("glass" as const);
  const before = createMemo(() => (props.page ? addressed(props.page, chosen) : null));
  /* the open editor's, else the address's; as it was last while the page is on its way out */
  const e = createMemo<Look>(was => props.home?.editor ?? before() ?? was!);
  const fx = {
    kind: () => e().effects.kind(),
    settings: (kind: EffectKind) => e().effects.settings(kind)
  };
  /* whether the look is the reader's own over an address that names none, and nobody has read it yet */
  const unsure = () => !props.home && !live() && !!props.page && !props.page.styled;
  let lasting!: HTMLElement;
  let other: HTMLElement | undefined;
  const [both, setBoth] = createSignal(untrack(unsure));
  createEffect(
    () => both() && !!props.home,
    through => {
      if (!through) return;
      const timer = setTimeout(() => setBoth(false));
      return () => clearTimeout(timer);
    }
  );
  /* the keyboard goes with the press that left it on the other */
  createEffect(unsure, (now, was) => {
    if (was && !now && other?.contains(document.activeElement))
      lasting.querySelector("button")?.focus({ preventScroll: true });
  });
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
  /* the palette in a style with the page's soft and grain: the header's swatch and a style's tile */
  const paintIn = (style: Style) => {
    const at = e();
    return at.soft() || at.grain()
      ? pictureCss(
          pictureOf(at.stopsTaken(), { style, soft: at.soft(), grain: at.grain() }, at.wide()),
          at.angleIn(null)
        )
      : gradientCss(paint(), style, at.angleIn(null));
  };
  const set = () => e().opened().set;
  /* the look's name on the button, and what it adds to it: the effect playing, otherwise the style */
  const words = (kind: EffectKind | null) => {
    const at = e();
    const finish = [
      ...(at.softIn(kind) ? [t("Soft {value}", { value: at.softIn(kind) })] : []),
      ...(at.grain() ? [t("Grain {value}", { value: at.grain() })] : [])
    ];
    const summary = kind
      ? [
          effectSummary(
            fx.settings(kind),
            /* the blob has no angle */
            kind !== "blob" && set().angle ? at.angle() : null,
            fx.settings(kind).look
          )
        ]
      : [
          ...(set().steps
            ? [t("{count, plural, one {# step} other {# steps}}", { count: at.steps() })]
            : []),
          ...(set().angle ? [`${at.angle()}°`] : [])
        ];
    return {
      label: kind ? effectLabel(kind) : styleLabel(set().style ? at.style() : "auto"),
      summary: [...summary, ...finish].join(" · ")
    };
  };
  const said = createMemo(() => words(fx.kind()), {
    equals: (was, now) => was.label === now.label && was.summary === now.summary
  });
  /* the blob as it would play: its shape the palette's own suggestion until one is set */
  const blob = () => {
    const s = fx.settings("blob");
    return s.look.shape === null
      ? { ...s, look: { ...s.look, shape: blobShapeOf(e().seed()) } }
      : s;
  };
  /* An effect's still by its name, which the server's style in the head paints wherever it stands (server/glass-still.ts,
     blob-still.ts, fx-still.ts): what the swatch shows until an editor is open, and while a picture's code comes. */
  const still = (kind: EffectKind) => {
    const look = () => fx.settings(kind).look;
    return kind === "glass" ? (
      <span
        class={styles.swatchStill}
        data-glass-still={glassStillKey(
          glassColors(e().palette()),
          e().angleIn(kind),
          look().shape
        )}
      />
    ) : kind === "blob" ? (
      <span class={styles.swatchStill} data-blob-still={blobStillKey(e().seed(), blob().look)} />
    ) : (
      <span
        class={styles.swatchStill}
        data-fx-still={fxStillKey(kind, e().seed(), fxLookOf(look(), e().angleIn(kind)))}
      />
    );
  };
  /* an effect's picture, which follows the palette: the header's swatch and the effect's tile */
  const art = (kind: EffectKind) => {
    const look = () => fx.settings(kind).look;
    return (
      <Show when={props.home} fallback={still(kind)}>
        {home => {
          const { GlassArt, BlobArt, FxArt } = untrack(home).parts;
          return (
            <Loading fallback={still(kind)}>
              {kind === "glass" ? (
                <GlassArt
                  colors={glassColors(e().palette())}
                  angle={e().angleIn(kind)}
                  shape={look().shape}
                />
              ) : kind === "blob" ? (
                <BlobArt palette={e().palette()} settings={blob()} />
              ) : (
                <FxArt
                  kind={kind}
                  palette={e().palette()}
                  angle={e().angleIn(kind)}
                  shape={look().shape}
                  steps={look().steps}
                  zoom={look().zoom}
                  path={look().path}
                  bg={look().bg}
                />
              )}
            </Loading>
          );
        }}
      </Show>
    );
  };
  /* the menu's tiles make their pictures as it is drawn open (Appearance.tsx), as a list's do: made with the corner,
     each asked for its still's code with the page's start and drew one unseen after every edit */
  const extras: readonly ExtraTile[] = EFFECTS.map(kind => ({
    key: kind,
    label: effectLabel(kind),
    get art() {
      return art(kind);
    },
    get chosen() {
      return fx.kind() === kind;
    },
    onChoose: () =>
      press(({ editor }) => {
        editor.clearPeek();
        editor.effects.choose(kind);
      }),
    onPeek: () => props.home?.editor.peekEffect(kind)
  }));
  /* the Soft field, aside while the blob plays, which takes none: the reader's soft is kept for the others */
  const softField = () => {
    const kind = fx.kind();
    return kind && !EFFECT_KINDS[kind].soft ? null : e().soft();
  };
  /* The menu is made before it is shown: the fields of the effect playing, whose code loads as they are made, are made
     as it is first open over an effect that plays and an editor whose settings they set, and stay. */
  const met = createMemo<Home | null>(was =>
    was || (open() && fx.kind()) ? (props.home ?? was ?? null) : null
  );
  /* the glass's while none plays, unseen: the styles' fields stand in their place */
  const fieldsKind = (): EffectKind => fx.kind() ?? "glass";
  const fields = createMemo<Element>(() => {
    const home = met();
    if (!home) return undefined;
    const { editor } = home;
    const { BlobFields, EffectFields } = home.parts;
    return (
      <Loading>
        <Show
          when={fieldsKind() === "blob"}
          fallback={<EffectFields editor={editor} kind={fieldsKind()} />}
        >
          <BlobFields editor={editor} />
        </Show>
      </Loading>
    );
  });
  /* the menu's settings as one object whose parts are read as the menu reads them (list/ListAppearance.tsx): the menu
     stays made while it is put away, and each part follows an edit of its own alone */
  const menu: Omit<AppearanceProps, "floating" | "away"> = {
    options: APPEARANCE_OPTIONS,
    auto: true,
    get style() {
      return !fx.kind() && set().style ? e().style() : "auto";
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
    get soft() {
      return softField();
    },
    get grain() {
      return e().grain();
    },
    onSoft: v => press(({ editor }) => editor.setSoft(v)),
    onGrain: v => press(({ editor }) => editor.setGrain(v)),
    onStyle: style =>
      press(({ editor }) => {
        editor.clearPeek();
        editor.effects.choose(null);
        if (style === "auto") editor.letViewGo("style");
        else editor.setStyle(style);
      }),
    onSteps: v =>
      press(({ editor }) => (v === "auto" ? editor.letViewGo("steps") : editor.setSteps(v))),
    onAngle: v =>
      press(({ editor }) => (v === "auto" ? editor.letViewGo("angle") : editor.setAngle(v))),
    onPeek: style => props.home?.editor.peekStyle(style),
    get onReset() {
      const editor = props.home?.editor;
      const { style, steps, angle } = set();
      return style || steps || angle || editor?.effects.changed() || editor?.finishChanged()
        ? () =>
            press(({ editor }) => {
              editor.clearPeek();
              editor.letViewGo();
            })
        : undefined;
    },
    extras,
    get extraFields() {
      return fields();
    },
    onClose: () => {
      letPeekGo();
      setOpen(false);
    }
  };
  const toggle = () => {
    letPeekGo();
    setOpen(!open());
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
      <span
        ref={el => {
          lasting = el;
        }}
        class={unsure() ? styles.glassOn : styles.lasting}
      >
        <Appearance
          swatch={fx.kind() ? "transparent" : paintIn(e().style())}
          swatchArt={
            <Show when={fx.kind()} keyed>
              {kind => art(kind)}
            </Show>
          }
          label={said().label}
          summary={said().summary}
          open={open()}
          onToggle={toggle}
          onReach={() => {
            /* an effect's tile may be pressed: its still's code comes first, and the effects' fields; and the blur, for
               the Soft field */
            for (const asked of [
              import("./glass-draw.ts").then(m => m.loadStill()),
              import("./blob-draw.ts").then(m => m.loadBlob()),
              import("./fx-draw.ts").then(m => m.loadFx()),
              props.home?.parts.EffectFields.preload(),
              loadSoft()
            ])
              asked?.catch(() => {});
          }}
          menu={menu}
        />
      </span>
      <Show when={both()}>
        <span
          ref={el => {
            other = el;
          }}
          class={unsure() ? styles.glassOff : styles.through}
        >
          <AppearanceButton
            swatch={paintIn(e().style())}
            {...words(null)}
            open={open()}
            onToggle={toggle}
          />
        </span>
      </Show>
    </>
  );
}

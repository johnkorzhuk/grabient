import { STEPS_MAX, STYLE_LABELS, type Style, type StyleChoice } from "@grabient/engine/view.ts";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import styles from "./Appearance.module.css";
import { BarRim } from "./BarRim.tsx";
import { Button } from "./Button.tsx";
import { backCloses, focusLeft, pressOutside, shieldPlace, typingIn } from "./dismiss.ts";
import { Icon } from "./Icon.tsx";
import { msg, t } from "./i18n.ts";
import joined from "./joined.module.css";
import { placeMenu } from "./Menu.tsx";
import { fingers } from "./pointer.ts";
import { Scrub } from "./Scrub.tsx";
import { Text } from "./Text.tsx";
import { tooltip } from "./Tooltip.tsx";
import { inTurn } from "./turns.ts";

/* How the palette is drawn: style, steps and angle in one control. The button reads the current look over a swatch of
   it and opens a tile per style, painted with the palette at hand, then Steps and Angle. On a list route nothing is
   chosen by default: each palette keeps its own look, Steps and Angle read Auto a step under their floor, and a chosen
   tile chosen again lets it go. Once anything is chosen there, a reset joined to the button's end lets all of it go.
   A tile previews its style on hover wherever there is artwork to preview it on, and only a click commits; a finger,
   with no hover, commits with a tap. A tile's press is its whole cell, so the cells touch and the preview lets go only
   when the pointer leaves the tiles. */

/** The tiles in the menu's order: each style, then its bands, so the grid stands Linear, Radial and Angular across
    with their bands beneath, and the keyboard reads each style before its bands. */
export const APPEARANCE_OPTIONS: readonly Style[] = [
  "linearGradient",
  "linearSwatches",
  "radialGradient",
  "radialSwatches",
  "angularGradient",
  "angularSwatches"
];
/** A style's name in the reader's language; As saved where each palette keeps its own. */
export const styleLabel = (s: StyleChoice): string =>
  t(s === "auto" ? msg("As saved") : STYLE_LABELS[s]);

export function AppearanceButton(props: {
  /** the palette at hand drawn as it is set: the swatch */
  swatch: string;
  /** the style's name, or As saved */
  label: string;
  /** what is set apart from it: "8 steps · 45°"; empty for nothing */
  summary?: string;
  open: boolean;
  onToggle: () => void;
  /** a pointer or the keyboard reached the button: a press may follow */
  onIntent?: () => void;
  /** a route with anything set: the menu's Reset, pressed from the button */
  onReset?: () => void;
}) {
  let button!: HTMLButtonElement;
  const tip = tooltip(() => t("Appearance"));
  const tipReset = tooltip(() => t("Reset"));
  return (
    <span class={styles.host}>
      <span class={joined.part} data-press="">
        <BarRim square={props.onReset ? "end" : undefined} />
        {/* on a phone the button is its swatch alone, so its name says what it opens, then what is set */}
        <button
          ref={el => {
            button = el;
            tip(el);
          }}
          type="button"
          class={styles.button}
          data-open={props.open ? "" : undefined}
          data-joined={props.onReset ? "" : undefined}
          aria-expanded={props.open ? "true" : "false"}
          aria-controls="appearance-menu"
          aria-label={t(
            props.summary ? msg("Appearance: {label}, {summary}") : msg("Appearance: {label}"),
            {
              label: props.label,
              summary: props.summary
            }
          )}
          onPointerEnter={() => props.onIntent?.()}
          onFocus={() => props.onIntent?.()}
          onClick={() => props.onToggle()}
        >
          <span class={styles.swatch} style={{ background: props.swatch }} aria-hidden="true" />
          <span class={styles.summary}>
            <span>{props.label}</span>
            <Show when={props.summary}>
              <span class={styles.detail}>· {props.summary}</span>
            </Show>
          </span>
          <span class={styles.chevron} data-open={props.open ? "" : undefined}>
            <Icon name="chevron" size={14} />
          </span>
        </button>
      </span>
      <Show when={props.onReset}>
        <span class={[joined.part, styles.clear]} data-press="">
          <BarRim square="start" />
          <button
            ref={tipReset}
            type="button"
            class={joined.end}
            aria-label={t("Reset appearance")}
            onClick={e => {
              /* the press leaves once there is nothing to reset, so a keyboard goes back to the button */
              const keyboard = e.currentTarget.matches(":focus-visible");
              props.onReset?.();
              if (keyboard) button.focus({ preventScroll: true });
            }}
          >
            <Icon name="close" size={14} />
          </button>
        </span>
      </Show>
    </span>
  );
}

export interface AppearanceProps {
  /** the tiles, in order */
  options: readonly Style[];
  /** the chosen style, or auto: each palette its own, no tile chosen */
  style: StyleChoice;
  /** a list route: Steps and Angle read Auto under their floor, and a chosen tile chosen again lets it go */
  auto?: boolean;
  steps: number | "auto";
  /** null where the style drawn takes no angle: the field steps aside */
  angle: number | "auto" | null;
  /** the fewest stops this route can ask for */
  stepsMin: number;
  /** a tile's paint: the palette at hand drawn that way */
  bg: (s: Style) => string;
  onStyle: (s: StyleChoice) => void;
  onSteps: (v: number | "auto") => void;
  onAngle: (v: number | "auto") => void;
  /** a preview while the pointer or the keyboard rests on a tile, where there is artwork to preview it on */
  onPeek?: (s: Style | null) => void;
  /** anything set: each palette back to its own look */
  onReset?: () => void;
  /** floating over the page: a press anywhere else puts it away */
  floating?: boolean;
  /** made and laid out, and not shown yet: a floating menu before its button is pressed, and after it is put away */
  away?: boolean;
  /** absent where the menu is part of its page: no Close, and the keys stay the page's */
  /** `left` where the browser's Back has led on from the page the menu was opened on */
  onClose?: (left?: boolean) => void;
}

/* the width a page lays its header out for a phone by, where the stylesheet places the menu alone */
const PHONE = "(max-width: 800px)";
/* where a floating menu stands over what it changes rather than beside it: a phone, upright or on its side */
const COVERS = `${PHONE}, (max-height: 500px) and (pointer: coarse)`;

export function AppearanceMenu(props: AppearanceProps) {
  let root!: HTMLDivElement;
  const auto = () => !!props.auto;
  const off = () => props.onPeek?.(null);
  /* a press of the mouse takes the focus from the tile that had it, on its way to the click: the preview under the
     pointer stands until the click commits it, or the pointer leaves */
  let pressed = false;
  const leave = () => {
    pressed = false;
    off();
  };
  const blurred = () => {
    if (!pressed) off();
  };
  /* Escape and Close hand the keyboard back to the button that opened the menu; a press elsewhere, or the keyboard
     leaving it for the page, leaves it be */
  const button = () => document.querySelector('[aria-controls="appearance-menu"]');
  const closeBack = () => {
    const inside = root.contains(document.activeElement);
    props.onClose?.();
    if (inside)
      document
        .querySelector<HTMLElement>('[aria-controls="appearance-menu"]')
        ?.focus({ preventScroll: true });
  };
  /* Close is found by its name in the reader's language, when Reset leaves under the focus */
  const closeLabel = t("Close");
  /* each time it is shown it is placed and takes the keyboard */
  const shown = () => {
    if (props.floating) {
      // the menu stays from one opening to the next: a place a wider screen gave it would hold on a phone turned upright
      root.style.top = root.style.maxHeight = "";
      if (!matchMedia(PHONE).matches) placeMenu(root);
    }
    if (!props.onClose) return;
    root.querySelector<HTMLElement>('button[aria-pressed="true"]')?.focus({ preventScroll: true });
    const onEscape = (e: KeyboardEvent) => {
      /* a number being typed takes Escape to put itself back first */
      if (e.key !== "Escape" || typingIn(root, e.target)) return;
      e.stopPropagation();
      closeBack();
    };
    document.addEventListener("keydown", onEscape, true);
    const away = props.floating
      ? pressOutside(
          () => [root, button()],
          () => props.onClose?.()
        )
      : () => {};
    const back = props.floating ? backCloses(left => props.onClose?.(left)) : () => {};
    return () => {
      document.removeEventListener("keydown", onEscape, true);
      away();
      back();
    };
  };
  createEffect(
    () => !props.away,
    show => (show ? untrack(shown) : undefined)
  );
  /* A tile pressed on a phone puts the menu away, so what was chosen is seen (John, 1 Jan 2027: "on mobile when a new
     style is selected in the style options select menu should close"). The frame that answers the press has it, on the
     tile and on the page under the menu; the menu goes in the turn after, before the route takes the choice in one of
     its own. The fields keep it open. */
  const done = () => {
    if (!props.floating || !matchMedia(COVERS).matches) return;
    inTurn(() => {
      if (untrack(() => props.away)) return;
      shieldPlace(root);
      closeBack();
    }, true);
  };
  const choose = (s: Style) => {
    leave();
    done();
    props.onStyle(auto() && props.style === s ? "auto" : s);
  };
  const reset = () => {
    off();
    props.onReset?.();
    requestAnimationFrame(() =>
      root
        .querySelector<HTMLElement>(`button[aria-label="${CSS.escape(closeLabel)}"]`)
        ?.focus({ preventScroll: true })
    );
  };
  const stepsFloor = () => props.stepsMin - (auto() ? 1 : 0);
  const angleFloor = () => (auto() ? -1 : 0);
  return (
    <div
      ref={root}
      id={props.onClose && !props.away ? "appearance-menu" : undefined}
      class={styles.menu}
      data-away={props.away ? "" : undefined}
      data-floating={props.floating ? "" : undefined}
      data-keys={props.floating ? "menu" : undefined}
      onPointerLeave={off}
      onFocusOut={e => {
        if (props.floating && focusLeft(e, root, button())) props.onClose?.();
      }}
    >
      <div class={styles.head}>
        <Text variant="h3">{t("Appearance")}</Text>
        <span class={styles.tools}>
          <Show when={props.onReset}>
            <Button variant="ghost" size="sm" onClick={reset}>
              {t("Reset")}
            </Button>
          </Show>
          <Show when={props.onClose}>
            <Button
              icon
              variant="ghost"
              aria-label={closeLabel}
              tip={`${closeLabel} · Esc`}
              onClick={closeBack}
            >
              <Icon name="close" size={14} />
            </Button>
          </Show>
        </span>
      </div>
      {/* the preview lets go when the pointer leaves the tiles, never between two of them */}
      <div
        class={styles.tiles}
        onPointerDown={() => {
          pressed = true;
        }}
        onPointerLeave={leave}
      >
        <For each={props.options} keyed={false}>
          {style => {
            // unseen, a tile holds its paint: a palette being edited behind the menu asks nothing of it
            const paint = createMemo<string | undefined>(was =>
              props.away && was ? was : props.bg(style())
            );
            return (
              <button
                type="button"
                class={styles.tile}
                aria-label={styleLabel(style())}
                aria-pressed={props.style === style() ? "true" : "false"}
                onPointerEnter={e => {
                  if (e.pointerType !== "touch") props.onPeek?.(style());
                }}
                // a finger's tap focuses a tile on its way to the click, which commits: only the keyboard rests on one
                onFocus={e => {
                  if (e.currentTarget.matches(":focus-visible")) props.onPeek?.(style());
                }}
                onBlur={blurred}
                onClick={() => choose(style())}
              >
                <span class={styles.art} style={{ background: paint() }} aria-hidden="true" />
                <span class={styles.name} aria-hidden="true">
                  {styleLabel(style())}
                </span>
              </button>
            );
          }}
        </For>
      </div>
      <div class={styles.pair}>
        <Scrub
          label={t("Steps")}
          min={stepsFloor()}
          max={STEPS_MAX}
          step={1}
          grain={1}
          def={7}
          fmt={v => (v < props.stepsMin ? t("Auto") : String(Math.round(v)))}
          value={props.steps === "auto" ? stepsFloor() : props.steps}
          onInput={v => props.onSteps(v < props.stepsMin ? "auto" : Math.round(v))}
        />
        <Show when={props.angle !== null}>
          <Scrub
            label={t("Angle")}
            min={angleFloor()}
            max={360}
            step={1}
            grain={1}
            def={90}
            fmt={v => (v < 0 ? t("Auto") : `${Math.round(v)}°`)}
            value={props.angle === "auto" ? angleFloor() : (props.angle ?? 0)}
            onInput={v => props.onAngle(v < 0 ? "auto" : Math.round(v))}
          />
        </Show>
      </div>
    </div>
  );
}

/** The control whole: the button, and its menu floating beneath while open, in the header's corner. The menu is made
    unseen before its button is pressed, so the press has only to show it: as the pointer or the keyboard reaches the
    button, and on a finger's screen, which gives no such warning, once the page has nothing to do. */
export function Appearance(props: {
  swatch: string;
  label: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  menu: Omit<AppearanceProps, "floating" | "away">;
}) {
  const [made, setMade] = createSignal(false);
  const make = () => setMade(true);
  onSettled(() => (fingers() && !made() ? inTurn(make) : undefined));
  return (
    <span class={styles.control}>
      <AppearanceButton
        swatch={props.swatch}
        label={props.label}
        summary={props.summary}
        open={props.open}
        onToggle={props.onToggle}
        onIntent={make}
        onReset={props.menu.onReset}
      />
      <Show when={props.open || made()}>
        <AppearanceMenu {...props.menu} away={!props.open} floating />
      </Show>
    </span>
  );
}

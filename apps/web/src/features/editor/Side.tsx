import { K_MAX, K_MIN } from "@grabient/engine";
import { stopNear } from "@grabient/engine/strip.ts";
import { msg, t } from "@grabient/i18n";
import { HexField } from "@grabient/ui/HexField.tsx";
import { Keyframes } from "@grabient/ui/Keyframes.tsx";
import { printing } from "@grabient/ui/live.ts";
import { createHold } from "@grabient/ui/press.ts";
import { tooltip } from "@grabient/ui/Tooltip.tsx";
import { space } from "@grabient/ui/tokens.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import {
  createEffect,
  createMemo,
  createSignal,
  type Element,
  For,
  onSettled,
  Show,
  untrack
} from "solid-js";
import { Actions, AxisRow } from "./Controls.tsx";
import type { Panel } from "./Corner.tsx";
import styles from "./Editor.module.css";
import type { PaletteEditor } from "./editor.ts";
import type { PaletteSave } from "./save.ts";
import { createNear, trail } from "./trail.ts";

/* The side's rows, and the rail that stands for them while the side is away: the editor's editing parts, whose code
   comes after the first screen's. The page (Editor.tsx) keeps the side's place; the rows come into it one at a time,
   and each reads the palette through a trail (trail.ts), so one out of the window never holds a press back. */

/* the plots' height where the controls follow the strip, and the least and most beside the page. The least lets a low
   window hold the whole side, a laptop's of 650 pixels and an iPad's on its side: at 96 Random, undo and the hex stood
   under its edge, and nothing said so */
const PLOT_FLOW = 132;
const PLOT_LEAST = 56;
const PLOT_MOST = 220;
/* a field typed in on a touch screen: how far down the window it may stand and be over any keyboard, the room the side
   gives its rows to rise there (more than any keyboard is tall), and the least a row keeps under the side's top */
const OVER_KEYS = 1 / 3;
const TYPING_ROOM = "60dvh";
const LIFT_GAP = space.s4;
const AXES = ["l", "c", "h"] as const;

/** The keyframe rail, while the side is away: between the picture and the strip. Holding a keyframe brings the side
    back, where its numbers are. */
export function Rail(props: { editor: PaletteEditor; panel: Panel }) {
  const e = props.editor;
  let rail!: HTMLDivElement;
  const reveal = () =>
    queueMicrotask(() => {
      if (e.held().length && !props.panel.open()) props.panel.toggle();
    });
  /* a finger's long press adds a keyframe to the hold or lets it go, as Ctrl or Cmd does; its click is swallowed */
  let pressed = -1;
  let longed = false;
  const hold = createHold(() => {
    if (pressed < 0) return;
    longed = true;
    e.pick(pressed, "toggle");
    reveal();
  });
  /* the side comes back and the rail goes: the keyboard moves to the same keyframe among the side's chips */
  const handOn = (j: number) => {
    if (!rail.contains(document.activeElement)) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`aside [role="listbox"] [data-i="${j}"]`)?.focus()
      )
    );
  };
  const x = (i: number) => (e.K() > 1 ? (i / (e.K() - 1)) * 100 : 50);
  return (
    <div
      ref={rail}
      class={styles.rail}
      dir="ltr"
      role="listbox"
      aria-multiselectable="true"
      aria-label={t("Keyframes")}
    >
      <i class={styles.railLine} aria-hidden="true" />
      <For each={e.shownKeyframes()} keyed={false}>
        {(stop, i) => (
          <button
            type="button"
            role="option"
            class={styles.handle}
            data-held={e.held().includes(i) ? "" : undefined}
            aria-selected={e.held().includes(i) ? "true" : "false"}
            aria-label={t("Keyframe {number}, {hex}", { number: i + 1, hex: stop().hex })}
            tabindex={i === Math.max(0, e.lead()) ? 0 : -1}
            style={{ "--x": `${x(i).toFixed(2)}%`, "--c": stop().paint ?? stop().hex }}
            ref={tooltip(() => t("Keyframe {number} · {hex}", { number: i + 1, hex: stop().hex }))}
            onKeyDown={event => {
              const to =
                event.key === "ArrowRight"
                  ? i + 1
                  : event.key === "ArrowLeft"
                    ? i - 1
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? e.K() - 1
                        : null;
              if (to === null) return;
              event.preventDefault();
              const j = Math.max(0, Math.min(e.K() - 1, to));
              handOn(j);
              e.pick(j, event.shiftKey ? "range" : "only");
              reveal();
            }}
            onPointerDown={event => {
              longed = false;
              if (event.pointerType === "touch") {
                pressed = i;
                hold.down(event);
              }
            }}
            onPointerMove={event => hold.move(event)}
            onPointerUp={event => {
              hold.up(event);
              pressed = -1;
            }}
            onPointerCancel={() => {
              hold.cancel();
              pressed = -1;
            }}
            onContextMenu={event => event.preventDefault()}
            onClick={event => {
              if (longed) {
                longed = false;
                return;
              }
              handOn(i);
              e.pick(
                i,
                event.shiftKey ? "range" : event.metaKey || event.ctrlKey ? "toggle" : "one"
              );
              reveal();
            }}
          />
        )}
      </For>
    </div>
  );
}

/** The side's rows: the keyframes, the three axes and the actions, then the hex of a keyframe held alone. They stand in
    the side the page holds a place for (`side`), whose name and scroll are its own. */
export function Side(props: {
  editor: PaletteEditor;
  save: PaletteSave;
  /** the rows follow the strip in the page's own scroll */
  narrow: boolean;
  side: HTMLElement;
}) {
  const e = props.editor;
  const { side } = props;
  let rows!: HTMLDivElement;
  let acts!: HTMLDivElement;
  /* The plots share what the window leaves the side under its other rows, read from the rows themselves, so a plot's
     own height takes no part in it. In a window too low for the plots at their least the side scrolls its rows. */
  const [plotH, setPlotH] = createSignal(160);
  onSettled(() => {
    if (props.narrow) return;
    let frame = 0;
    const size = () => {
      frame = 0;
      const others = rows.offsetHeight + acts.offsetHeight - 3 * untrack(plotH);
      setPlotH(
        Math.max(PLOT_LEAST, Math.min(PLOT_MOST, Math.floor((side.clientHeight - others) / 3)))
      );
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(size);
    };
    const sizes = new ResizeObserver(soon);
    for (const at of [side, rows, acts]) sizes.observe(at);
    size();
    return () => {
      sizes.disconnect();
      cancelAnimationFrame(frame);
    };
  });
  const height = () => (props.narrow ? PLOT_FLOW : plotH());
  /* A field typed in on a touch screen beside the page: the keyboard takes the window's lower half, where most of the
     side's fields stand, and the side is pinned, so no scroll of the page brings one up. The side gives its rows room
     to rise and brings the field's row into the window's top third, as far as it needs; a field there already moves
     nothing. When typing ends the room goes and the rows stand where they stood. */
  let stood = -1;
  const lift = (event: FocusEvent) => {
    const field = event.target;
    if (
      props.narrow ||
      !(field instanceof HTMLInputElement) ||
      field.readOnly ||
      !matchMedia("(pointer: coarse)").matches
    )
      return;
    const row = (field.closest('[dir="ltr"]') ?? field).getBoundingClientRect();
    const by = Math.min(
      row.bottom - innerHeight * OVER_KEYS,
      row.top - side.getBoundingClientRect().top - LIFT_GAP
    );
    if (by <= 0) return;
    if (stood < 0) stood = side.scrollTop;
    side.style.setProperty("--typing", TYPING_ROOM);
    side.scrollTop += by;
  };
  const lower = (event: FocusEvent) => {
    const next = event.relatedTarget;
    if (stood < 0 || (next instanceof HTMLInputElement && !next.readOnly && side.contains(next)))
      return;
    side.style.removeProperty("--typing");
    side.scrollTop = stood;
    stood = -1;
  };
  onSettled(() => {
    side.addEventListener("focusin", lift);
    side.addEventListener("focusout", lower);
    return () => {
      side.removeEventListener("focusin", lift);
      side.removeEventListener("focusout", lower);
    };
  });
  /* Where the rows follow the strip they stand under the first screen, and each axis comes in a turn of its own into
     the room its section keeps, so a phone answers between them; beside the page they come at once, as the reader sees
     them. */
  const [axes, setAxes] = createSignal(untrack(() => props.narrow) ? 0 : AXES.length);
  createEffect(
    () => [axes(), printing()] as const,
    ([shown, now]) => {
      if (shown === AXES.length) return;
      if (!now) return inTurn(() => setAxes(shown + 1));
      setAxes(AXES.length);
    }
  );
  return (
    <>
      <div ref={rows} class={styles.rows}>
        <Section>
          {() => (
            <Keyframes
              stops={e.shownKeyframes()}
              selection={e.held()}
              lead={e.lead() >= 0 ? e.lead() : undefined}
              onPick={e.pick}
              onSweep={e.sweep}
              onRestore={e.restore}
              min={K_MIN}
              max={K_MAX}
              onAdd={() => e.addKeyframe()}
              onRemove={() => e.removeKeyframes()}
              removeLabel={t(e.multi() ? msg("Remove keyframes") : msg("Remove keyframe"))}
            />
          )}
        </Section>
        <For each={AXES}>
          {(axis, i) => (
            <Section ruled axis>
              {near => (
                <Show when={i() < axes()}>
                  <AxisRow editor={trail(e, near)} axis={axis} height={height()} />
                </Show>
              )}
            </Section>
          )}
        </For>
      </div>
      <div ref={acts} class={styles.section} data-ruled="">
        <Actions editor={e} save={props.save} />
        {/* the hex of a keyframe held alone; its line is kept while none is, so nothing moves */}
        <div class={styles.hexRoom}>
          <Show when={!e.whole() && !e.multi()}>
            <HexField
              quiet
              value={e.shownKeyframes()[e.lead()]?.hex ?? "#000000"}
              onCommit={value => e.setHex(value)}
              onPick={value => void e.setHex(value, false)}
              beside={() => (props.narrow ? undefined : side)}
            />
          </Show>
          <Show when={!props.narrow}>
            <Reading editor={e} />
          </Show>
        </div>
      </div>
    </>
  );
}

/* one of the side's sections, which says whether it is near the window */
function Section(props: {
  ruled?: boolean;
  /** it keeps an axis's room where the rows follow the strip, before the axis comes and after */
  axis?: boolean;
  children: (near: () => boolean) => Element;
}) {
  let box!: HTMLDivElement;
  const near = createNear(() => box);
  return (
    <div
      ref={box}
      class={styles.section}
      data-ruled={props.ruled ? "" : undefined}
      data-axis={props.axis ? "" : undefined}
    >
      {props.children(near)}
    </div>
  );
}

/* the stop a plot or the color solid is being read at, as the strip lifts it, said again at the hex line's end; the
   last one read stays while its line fades */
function Reading(props: { editor: PaletteEditor }) {
  const e = props.editor;
  const read = createMemo(() => {
    const at = e.reading();
    const list = e.shownStops();
    return at === null || !list.length ? null : list[stopNear(list.length, at)];
  });
  const lastRead = createMemo<ReturnType<typeof read>>(prev => read() ?? prev ?? null);
  return (
    <span
      class={styles.read}
      data-unread={read() ? undefined : ""}
      data-reading=""
      aria-hidden="true"
      dir="ltr"
    >
      <Show when={lastRead()}>
        {stop => (
          <>
            <span class={styles.readSwatch} style={{ background: stop().paint ?? stop().hex }} />
            <span>{stop().hex}</span>
          </>
        )}
      </Show>
    </span>
  );
}

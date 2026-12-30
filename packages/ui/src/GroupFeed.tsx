import { isServer } from "@solidjs/web";
import { type Element, For, isHydrating, NoHydration, Show, untrack } from "solid-js";
import styles from "./GroupFeed.module.css";
import { StillContext } from "./still.ts";
import { columnBefore, createHeights, createWindow, type WindowRoom } from "./window.ts";

/* the room and the heights of the groups as they last stood, so a feed returned to lays out at its depth */
const room: WindowRoom = { top: 0, width: 0 };
const heights = new Map<string, number>();
/* the space between groups: the feed's gap in its styles (--space-s16) */
const GAP = 64;

/** A feed of groups of their own heights (a collection and its first palettes): only the groups near the viewport are
    drawn (window.ts), measured once drawn and estimated before. The server draws the first `initial`, the first
    `live` of them hydrated and the rest still until the reader moves; padding stands in for the others. A group the
    browser draws on its own is given the feed's width, so it can leave out what that width would hide. */
export function GroupFeed<T>(props: {
  items: readonly T[];
  key: (item: T) => string;
  /** a group; with the feed's width where the browser draws it on its own, none where it stands as the server drew
      it (on the server, and hydrated) */
  group: (item: () => T, width?: () => number) => Element;
  /** a group's height before it is measured, at the feed's width */
  estimate: (item: T, width: number) => number;
  initial: number;
  live?: number;
  depth?: number;
}) {
  const before = columnBefore(room, "main [data-count]:has([data-group])");
  for (const group of before?.querySelectorAll<HTMLElement>("[data-group]") ?? [])
    heights.set(group.dataset.group!, group.offsetHeight);
  const measured = createHeights(heights);
  const win = createWindow({
    count: () => props.items.length,
    size: (i, width) => {
      const item = props.items[i]!;
      return measured.of(props.key(item)) ?? props.estimate(item, width);
    },
    gap: () => GAP,
    initial: () => props.initial,
    depth: props.depth,
    room
  });
  const live = () => Math.min(props.initial, props.live ?? props.initial);
  const shown = () => {
    const [start, end] = win.range();
    return win.started() ? props.items.slice(start, end) : props.items.slice(0, live());
  };
  return (
    <div
      ref={win.ref}
      class={styles.feed}
      data-count={props.items.length}
      style={{ "--before": `${win.before()}px`, "--after": `${win.after()}px` }}
    >
      <For each={shown()} keyed={props.key}>
        {item => {
          /* the feed keeps a group by its key, so a group's key is its own for good */
          const key = untrack(() => props.key(item()));
          const alone = !isServer && !isHydrating();
          return (
            <div ref={measured.measure(key)} data-group={key}>
              {props.group(item, alone ? win.width : undefined)}
            </div>
          );
        }}
      </For>
      <Show when={!win.started() && live() < Math.min(props.initial, props.items.length)}>
        {/* the groups the server drew that no component owns until the window starts (data-still), as PaletteFeed's */}
        <div class={styles.still} ref={win.wake} data-still="">
          <NoHydration>
            <StillContext value={true}>
              <For each={props.items.slice(live(), props.initial)}>
                {item => <div data-group={props.key(item)}>{props.group(() => item)}</div>}
              </For>
            </StillContext>
          </NoHydration>
        </div>
      </Show>
    </div>
  );
}

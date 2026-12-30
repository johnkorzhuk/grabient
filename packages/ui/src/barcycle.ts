import { createEffect, createSignal, onSettled, untrack } from "solid-js";
import { barWatched, type Film } from "./barfilm.ts";
import { lchSamples, MOVES, type Move, mixStops, toHexes, toSrgb } from "./bartween.ts";
import { reducedMotion } from "./motion.ts";
import { waterAllowed } from "./renderer.ts";

/* The wordmark's bar cycling through the palettes in view: it dwells on each, then tweens to the next with the next of
   four moves. A new list (compared by its colors, since a page may hand in a fresh array of the same palettes) tweens
   at once from wherever the bar is. While `follow` gives colors (a brand page's water, a held palette such as the
   editor's) the bar mirrors them instead, so the next tween starts from what was on screen. Under reduced motion the
   bar holds and a new list lands at once; on a software renderer each change lands in one frame, since every frame of
   a tween repaints the header's glass. Paced by time; the clock stops while the tab is hidden. It asks for frames only
   while the bar moves: through a dwell it waits on a timer, which a new list or colors to mirror cut short, and while
   it mirrors it draws each colors `follow` gives once and waits for the next, so a palette's page standing still asks
   for none (a brand page's palette arriving gives new colors every frame, and has one each).
   With somewhere to show a film (`film`), a tween is drawn ahead as one picture the browser's compositor plays, and
   the stops wait for its end: a frame of it asks nothing of the page, whose presses then never wait on the bar. What
   else wears the bar's colors (a rim with focus, the wordmark's light under the pointer) is stepped along meanwhile.
   Browser only. */
/** How often what else wears the bar is stepped while a film plays, in milliseconds. */
const STEP_MS = 100;

export function createBarCycle(
  palettes: () => readonly (readonly string[])[],
  opts: {
    n?: number;
    dwell?: number;
    tween?: number;
    follow?: () => readonly string[] | null | undefined;
    /** shows a tween's film, or none once the stops are what it ended on */
    film?: (film: Film | null) => void;
  } = {}
): () => readonly string[] {
  const n = opts.n ?? 32;
  const dwell = opts.dwell ?? 4;
  const tween = opts.tween ?? 2.2;
  const keyOf = (list: readonly (readonly string[])[]) => list.map(p => p.join(",")).join("|");
  let list = untrack(palettes);
  let key = keyOf(list);
  let a = lchSamples(list[0] ?? [], n);
  let b = a;
  let current = a;
  const [stops, setStops] = createSignal<readonly string[]>(toHexes(a));
  let index = 0;
  let count = 0;
  let phase = dwell;
  let running = false;
  let still = false;
  let stepped = false;
  let dir: 1 | -1 = 1;
  let move: Move = MOVES[0];
  /* the film on: when it began, in the clock of performance.now, and how far into the tween */
  let rolling: { at: number; from: number } | null = null;
  const filmed = () => (rolling ? rolling.from + (performance.now() - rolling.at) / 1000 : tween);
  /* the film ends, the bar at what it showed last */
  const cut = () => {
    if (!rolling) return;
    current = mixStops(a, b, filmed() / tween, move, dir);
    rolling = null;
    setStops(toHexes(current));
    opts.film?.(null);
  };
  /* from wherever the bar is, to the palette, with the next move; in steps it lands in this frame */
  const go = (target: readonly string[]) => {
    cut();
    a = current;
    b = lchSamples(target, n);
    move = MOVES[count % MOVES.length];
    dir = count % 2 ? -1 : 1;
    count++;
    phase = 0;
    if (stepped) {
      current = a = b;
      phase = tween;
      setStops(toHexes(b));
    }
  };
  createEffect(
    () => keyOf(palettes()),
    fresh => {
      if (fresh === key) return;
      key = fresh;
      list = untrack(palettes);
      index = 0;
      if (!list.length) return;
      if (still || !running) {
        current = a = b = lchSamples(list[0], n);
        setStops(toHexes(current));
        return;
      }
      go(list[0]);
      loop?.wake();
    }
  );
  let loop: { start(): void; stop(): void; wake(): void } | null = null;
  // colors to mirror, new ones or the first, end a wait at once; none any more, and the cycle carries on
  createEffect(
    () => opts.follow?.() ?? null,
    () => loop?.wake()
  );
  /* reduced, the bar stops where it is; moving again, it carries on from there */
  createEffect(reducedMotion, reduce => {
    still = reduce;
    if (reduce) loop?.stop();
    else loop?.start();
  });
  onSettled(() => {
    let last = 0;
    let raf = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let restAt = 0;
    let stopped = false;
    /* the colors last mirrored: the same ones again ask for no frame */
    let mirrored: readonly string[] | null = null;
    void waterAllowed().then(ok => {
      if (!ok) stepped = true;
    });
    /* a film cut short keeps its place in the tween, which the next one carries on from */
    const pause = () => {
      if (!rolling) return;
      phase = Math.min(tween, filmed());
      cut();
    };
    const frame = () => {
      pause();
      if (rest !== undefined) {
        clearTimeout(rest);
        rest = undefined;
        // the clock starts again with the next frame, so a tween woken early starts at its beginning
        last = 0;
      }
      if (!raf) raf = requestAnimationFrame(tick);
    };
    /* the rest of the tween as a film, a timer stepping what else wears the bar until it ends */
    const roll = () => {
      const [from, to, how, way, begun] = [a, b, move, dir, phase / tween];
      rolling = { at: performance.now(), from: phase };
      opts.film?.({
        seconds: tween - phase,
        at: u => toSrgb(mixStops(from, to, begun + (1 - begun) * u, how, way))
      });
      const step = () => {
        const at = filmed();
        if (at < tween) {
          if (barWatched()) setStops(toHexes(mixStops(a, b, at / tween, move, dir)));
          rest = setTimeout(step, Math.min(STEP_MS, (tween - at) * 1000));
          return;
        }
        rest = undefined;
        frame();
      };
      rest = setTimeout(step, STEP_MS);
    };
    const tick = (now: number) => {
      raf = 0;
      if (stopped || !running) return;
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      const followed = opts.follow?.();
      if (followed?.length) {
        cut();
        /* the same colors as the frame before: none to draw, and no frames until follow gives others */
        if (followed === mirrored) return;
        mirrored = followed;
        current = a = b = lchSamples(followed, n);
        phase = tween;
        setStops(followed);
      } else {
        mirrored = null;
        phase += dt;
        if (phase < tween && !stepped && opts.film) return roll();
        if (phase < tween) {
          current = mixStops(a, b, phase / tween, move, dir);
          setStops(toHexes(current));
        } else if (phase >= tween + dwell && list.length) {
          index = (index + 1) % list.length;
          go(list[index]);
        }
        if (phase >= tween) {
          // still until the dwell ends: no frames until then
          restAt = now;
          rest = setTimeout(
            () => {
              phase = Math.max(phase, tween + dwell);
              frame();
            },
            (tween + dwell - phase) * 1000
          );
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    const halt = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (rest === undefined) return;
      // a wait cut off by a hidden tab or reduced motion keeps the time it has waited, so the dwell carries on from there
      if (rolling) pause();
      else phase += (performance.now() - restAt) / 1000;
      clearTimeout(rest);
      rest = undefined;
    };
    const visible = () => {
      if (document.hidden) {
        halt();
        last = 0;
      } else if (running) frame();
    };
    loop = {
      start() {
        if (running || stopped) return;
        running = true;
        last = 0;
        frame();
      },
      stop() {
        running = false;
        halt();
      },
      wake() {
        if (running && !stopped && !document.hidden) frame();
      }
    };
    document.addEventListener("visibilitychange", visible);
    still = reducedMotion();
    if (!still) loop.start();
    return () => {
      stopped = true;
      loop?.stop();
      loop = null;
      document.removeEventListener("visibilitychange", visible);
    };
  });
  return stops;
}

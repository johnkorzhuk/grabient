import { reducesNow } from "@grabient/ui/motion.ts";
import { inTurn } from "@grabient/ui/turns.ts";

/* The eye in the ad's logo, which looks at the pointer while it is on the card: AdScene.tsx draws it over the logo's own
   and this moves it. */

/** A pixel of the eye, in the logo's units. */
const PIXEL = 2;
/** How far the iris turns, in pixels either way: across the white's widest rows, and a row up or down. */
const WIDE = 4;
const TALL = 1;
/** How far off the eye looks all the way, in the eye's own widths. */
const REACH = 3;
/** The seconds the iris takes to close most of the way to where it looks. */
const GLIDE = 0.08;
/** How far past halfway to the next pixel the iris goes before it shows there, in pixels: one that rests near the line
    between two never flickers from one to the other. */
const EDGE = 0.2;
/** The milliseconds the eye keeps looking after the pointer leaves, and after a finger lifts: a pointer that comes
    straight back finds it looking still, so quick moves in and out never send it to and fro. */
const REST = 450;
const HOLD = 1200;

/** Where the iris looks for a point `dx`, `dy` CSS px from the eye's middle, in pixels: toward it, as far as its
    distance over `reach` allows, alike either way until the lids stop it. */
export function irisToward(dx: number, dy: number, reach: number): readonly [number, number] {
  const distance = Math.hypot(dx, dy);
  if (!(distance > 0 && reach > 0)) return [0, 0];
  const k = (Math.min(1, distance / reach) / distance) * WIDE;
  return [dx * k, Math.max(-TALL, Math.min(TALL, dy * k))];
}

/** The pixel the iris shows at `value`, from the one it shows: that one, until `value` is past halfway to another by
    EDGE. */
export function irisPixel(shown: number, value: number): number {
  // || 0: a turn of none is 0, never -0
  return Math.abs(value - shown) > 0.5 + EDGE ? Math.round(value) || 0 : shown;
}

/** One frame of the iris's glide, a critically damped follow (Game Programming Gems 4, 8.1), exact at any frame rate:
    where it is and how fast it moves after `dt` seconds on its way from `at` to `to`. */
export function glide(
  at: number,
  speed: number,
  to: number,
  dt: number
): readonly [number, number] {
  const w = 2 / GLIDE;
  const x = w * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = at - to;
  const temp = (speed + w * change) * dt;
  return [to + (change + temp) * e, (speed - w * temp) * e];
}

/** Has the ad's eye look at the pointer while it is on the ad's drawing. Returns the way out. */
export function followPointer(art: HTMLElement): () => void {
  const live = art.querySelector("svg");
  const eye = live?.querySelector(":scope > g");
  const iris = live?.querySelector("[data-iris]");
  /* where the iris looks, where it is on its way there and how fast it moves, in pixels across and down, and the
     pixel it shows */
  const goal = [0, 0];
  const at = [0, 0];
  const speed = [0, 0];
  const shown = [0, 0];
  let frame = 0;
  let last = 0;
  /* the live eye shows while it follows; once the pointer has left and the iris looks ahead again, the picture's does */
  let away = true;
  const settle = () => {
    if (away) live?.removeAttribute("data-follows");
  };
  let resting: ReturnType<typeof setTimeout> | undefined;
  const show = () => {
    const x = irisPixel(shown[0]!, at[0]!);
    const y = irisPixel(shown[1]!, at[1]!);
    if (x === shown[0] && y === shown[1]) return;
    shown[0] = x;
    shown[1] = y;
    iris?.setAttribute("transform", `translate(${x * PIXEL} ${y * PIXEL})`);
  };
  /* a frame of the glide, at the display's rate, until the iris is where it looks */
  const tick = (now: number) => {
    frame = 0;
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
    last = now;
    let moving = false;
    for (const i of [0, 1]) {
      const [next, fast] = glide(at[i]!, speed[i]!, goal[i]!, dt);
      const there = Math.abs(next - goal[i]!) < 1e-3 && Math.abs(fast) < 1e-3;
      at[i] = there ? goal[i]! : next;
      speed[i] = there ? 0 : fast;
      moving ||= !there;
    }
    show();
    if (moving) frame = requestAnimationFrame(tick);
    else {
      last = 0;
      settle();
    }
  };
  /* the glide stops where it is */
  const halt = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  };
  /* under reduced motion the iris is where it looks at once */
  const look = (to: readonly [number, number]) => {
    clearTimeout(resting);
    goal[0] = to[0];
    goal[1] = to[1];
    if (!reducesNow()) {
      frame ||= requestAnimationFrame(tick);
      return;
    }
    halt();
    at[0] = to[0];
    at[1] = to[1];
    speed[0] = speed[1] = 0;
    show();
    settle();
  };
  const toward = (e: PointerEvent) => {
    const box = eye?.getBoundingClientRect();
    if (!box?.width) return;
    away = false;
    live?.setAttribute("data-follows", "");
    const dx = e.clientX - box.left - box.width / 2;
    const dy = e.clientY - box.top - box.height / 2;
    look(irisToward(dx, dy, box.width * REACH));
  };
  /* a finger's press is drawn first: a press on the ad opens its page, and the eye can wait a frame */
  let touch: PointerEvent | null = null;
  const touched = () => {
    if (touch) toward(touch);
  };
  const follow = (e: PointerEvent) => {
    if (e.pointerType !== "touch") return toward(e);
    touch = e;
    inTurn(touched, true);
  };
  /* the pointer left, or a finger lifted: the eye looks ahead again a moment later, unless the pointer comes back */
  const leave = (e: PointerEvent) => {
    clearTimeout(resting);
    resting = setTimeout(
      () => {
        away = true;
        look([0, 0]);
      },
      e.pointerType === "touch" ? HOLD : REST
    );
  };
  const stop = new AbortController();
  const on = { signal: stop.signal };
  art.addEventListener("pointerdown", follow, on);
  art.addEventListener("pointermove", follow, on);
  art.addEventListener("pointerleave", leave, on);
  return () => {
    stop.abort();
    touch = null;
    halt();
    clearTimeout(resting);
  };
}

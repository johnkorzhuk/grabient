import { whenIdle } from "@grabient/ui/idle.ts";
import { reducedMotion, reducesNow } from "@grabient/ui/motion.ts";
import {
  type Element as Children,
  createSignal,
  createUniqueId,
  onCleanup,
  onSettled,
  Show
} from "solid-js";
import styles from "./AdScene.module.css";
import arrow from "./pixeleye/arrow.svg?url";
import birdsDay from "./pixeleye/birds-day.svg?url";
import birdsDusk from "./pixeleye/birds-dusk.svg?url";
import { type Box, type Frame, PARTS, type Part, PLANE } from "./pixeleye/boxes.ts";
import cloud1Day from "./pixeleye/cloud1-day.svg?url";
import cloud1Dusk from "./pixeleye/cloud1-dusk.svg?url";
import cloud2Day from "./pixeleye/cloud2-day.svg?url";
import cloud2Dusk from "./pixeleye/cloud2-dusk.svg?url";
import cloud3Day from "./pixeleye/cloud3-day.svg?url";
import cloud3Dusk from "./pixeleye/cloud3-dusk.svg?url";
import cursor from "./pixeleye/cursor.svg?url";
import dawn from "./pixeleye/dawn.svg?url";
import dusk from "./pixeleye/dusk.svg?url";
import eye from "./pixeleye/eye.svg?url";
import frontDay from "./pixeleye/front-day.svg?url";
import frontDusk from "./pixeleye/front-dusk.svg?url";
import iris from "./pixeleye/iris.svg?url";
import lids from "./pixeleye/lids.svg?url";
import shut from "./pixeleye/shut.svg?url";
import sky from "./pixeleye/sky.svg?url";
import steam1 from "./pixeleye/steam1.svg?url";
import steam2 from "./pixeleye/steam2.svg?url";
import sun from "./pixeleye/sun.svg?url";
import wing1Day from "./pixeleye/wing1-day.svg?url";
import wing1Dusk from "./pixeleye/wing1-dusk.svg?url";
import wing2Day from "./pixeleye/wing2-day.svg?url";
import wing2Dusk from "./pixeleye/wing2-dusk.svg?url";
import words from "./pixeleye/words.svg?url";

/* The list ad's scene as it moves, and the logo's eye that follows the pointer: what ListAd lays over the still picture
   once the page is at rest. The maker's drawing plays its ten seconds as one animated picture, which a browser draws
   anew for every frame on the page's own thread: at a quarter of a desktop's speed it held that thread four fifths of
   the time the ad was in view, and every press waited on it. Here the drawing is cut into still layers
   (scripts/split-ad.ts), and every motion is a layer's own transform or opacity, which the browser's compositor plays
   with no work of the page's. A layer keeps its pixels in memory, so a small part's is cut to the part
   (pixeleye/boxes.ts). A thing that changes color between day and sunset is there twice, the sunset's fading in over
   the day's, which is the same blend of the two colors the drawing makes. The scene shows once every layer is ready,
   from its first moment, which the still picture is; under less motion it is not there and the still picture stays. */

/* The logo's eye as the picture draws it, in the logo's own units (160 by 26, a pixel of the eye two units): its
   ground, the white over it, the iris with its pupil and glints, and the outline over them all, which covers the
   picture's own eye whether it is open or shut. It lies where the picture lays the logo (5.5% in, 7.7% down, 38% by
   7.6% of the card, fitted to the start: ListAd.module.css), so it covers the picture's eye at every card's shape. */
const GROUND = "M12 5H26V7H30V9H33V11H35V15H33V17H30V19H26V21H12V19H8V17H5V15H3V11H5V9H8V7H12Z";
const WHITE = "M12 5H26V7H30V9H33V11H35V13H31V15H28V17H10V15H7V13H3V11H5V9H8V7H12Z";
const IRIS = "M15 5H23V7H25V9H27V17H25V19H23V21H15V19H13V17H11V9H13V7H15Z";
const LOWER = "M11 13H27V17H25V19H23V21H15V19H13V17H11Z";
const PUPIL = "M15 9H23V17H15Z";
const GLINT = "M14 8H18V12H14Z";
const SPARK = "M22 16H24V18H22Z";
const OUTLINE = `M12 2H26V4H30V6H33V8H36V11H38V15H36V18H33V20H30V22H26V24H12V22H8V20H5V18H2V15H0V11H2V8H5V6H8V4H12Z${GROUND}`;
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

/* The motion of each layer: its moments through the loop and its values at them, eased from one to the next, as the
   maker's stylesheet has them (pixeleye/scene.svg), in the units of the frame the drawing moves the part in: the sky's
   plane, which stretches with the card, or the computer, the logo, the press and the sun, which keep their shape
   (AdScene.module.css). A cloud's picture stands at its leftmost, so its values are from there. */
type Moments = readonly (readonly [at: number, ...values: number[]])[];
export interface Motion {
  /** the loop's length in seconds, and how far into it the layer starts */
  loop: number;
  ahead?: number;
  /** the easing between two moments: the control points of a cubic curve, a number of steps, or a hold */
  ease: readonly [number, number, number, number] | number;
  moments: Moments;
  css: (...values: number[]) => Keyframe;
}
const EASE = [0.25, 0.1, 0.25, 1] as const;
const IN_OUT = [0.42, 0, 0.58, 1] as const;
const HOLD_IT = 0;
const fades = (value: number): Keyframe => ({ opacity: value });
/* a unit of the sky's plane, across and down */
const X = `${100 / PLANE[2]}cqw`;
const Y = `${100 / PLANE[3]}cqh`;
const across = (value: number): Keyframe => ({ transform: `translateX(calc(${value} * ${X}))` });
const DAWN: Moments = [
  [0, 0],
  [0.24, 0],
  [0.37, 1],
  [0.81, 1],
  [0.95, 0],
  [1, 0]
];
const GOLD: Moments = [
  [0, 0],
  [0.33, 0],
  [0.48, 1],
  [0.68, 1],
  [0.88, 0],
  [1, 0]
];
const TONE: Moments = [
  [0, 0],
  [0.24, 0],
  [0.48, 1],
  [0.68, 1],
  [0.95, 0],
  [1, 0]
];
const WING: Moments = [
  [0, 1],
  [0.25, 0.58],
  [0.5, -1],
  [0.75, 0.58],
  [1, 1]
];
const STEAM: Moments = [
  [0, 0, 0, 0],
  [0.28, 0.8, 1, -3],
  [0.6, 0.6, -1, -7],
  [1, 0, 1, -12]
];
const flaps = (value: number): Keyframe => ({ transform: `scaleY(${value})` });
const rises = (opacity: number, x: number, y: number): Keyframe => ({
  opacity,
  transform: `translate(calc(${x} * var(--desk)), calc(${y} * var(--desk)))`
});
const MOTIONS: Record<string, readonly Motion[]> = {
  dawn: [{ loop: 10, ease: IN_OUT, moments: DAWN, css: fades }],
  gold: [{ loop: 10, ease: EASE, moments: GOLD, css: fades }],
  tone: [{ loop: 10, ease: EASE, moments: TONE, css: fades }],
  sun: [
    {
      loop: 10,
      ease: IN_OUT,
      moments: [
        [0, -12],
        [0.2, -12],
        [0.7, 12],
        [1, -12]
      ],
      css: y => ({ transform: `translateY(calc(${y} * var(--sun)))` })
    }
  ],
  cloud1: [
    {
      loop: 10,
      ease: IN_OUT,
      moments: [
        [0, 0],
        [0.55, 15],
        [1, 0]
      ],
      css: across
    }
  ],
  cloud2: [
    {
      loop: 10,
      ease: IN_OUT,
      moments: [
        [0, 9],
        [0.5, 0],
        [1, 9]
      ],
      css: across
    }
  ],
  cloud3: [
    {
      loop: 10,
      ease: IN_OUT,
      moments: [
        [0, 19],
        [0.6, 0],
        [1, 19]
      ],
      css: across
    }
  ],
  birds: [
    {
      loop: 10,
      ease: IN_OUT,
      moments: [
        [0, 0, 1],
        [0.45, 23, -6],
        [0.7, 19, -1],
        [1, 0, 1]
      ],
      css: (x, y) => ({ transform: `translate(calc(${x} * ${X}), calc(${y} * ${Y}))` })
    }
  ],
  wing1: [{ loop: 1, ease: HOLD_IT, moments: WING, css: flaps }],
  wing2: [{ loop: 1, ahead: 0.25, ease: HOLD_IT, moments: WING, css: flaps }],
  cursor: [
    {
      loop: 1,
      ease: HOLD_IT,
      moments: [
        [0, 1],
        [0.5, 0],
        [1, 1]
      ],
      css: fades
    }
  ],
  steam1: [{ loop: 2.5, ease: 12, moments: STEAM, css: rises }],
  steam2: [{ loop: 2.5, ahead: 1.25, ease: 12, moments: STEAM, css: rises }],
  arrow: [
    {
      loop: 5,
      ease: IN_OUT,
      moments: [
        [0, 0],
        [0.32, 0],
        [0.38, 4],
        [0.45, 0],
        [0.51, 4],
        [0.58, 0],
        [1, 0]
      ],
      css: x => ({ transform: `translateX(calc(${x} * var(--press)))` })
    }
  ],
  iris: [
    {
      loop: 10,
      ease: [0, 0, 1, 1],
      moments: [
        [0, 0, 0],
        [0.11, 0, 0],
        [0.13, 4, 1],
        [0.4, 4, 1],
        [0.42, 0, 0],
        [0.6, 0, 0],
        [0.62, 4, 1],
        [0.89, 4, 1],
        [0.92, 0, 0],
        [1, 0, 0]
      ],
      css: (x, y) => ({
        transform: `translate(calc(${x} * var(--logo)), calc(${y} * var(--logo)))`
      })
    }
  ],
  open: [
    {
      loop: 5,
      ease: HOLD_IT,
      moments: [
        [0, 1],
        [0.28, 0],
        [0.31, 1],
        [1, 1]
      ],
      css: fades
    }
  ],
  shut: [
    {
      loop: 5,
      ease: HOLD_IT,
      moments: [
        [0, 0],
        [0.28, 1],
        [0.31, 0],
        [1, 0]
      ],
      css: fades
    }
  ]
};
/* The scene is drawn this many times a second. Its fastest part of the sky moves a phone's pixel or so in that time,
   so it looks as smooth as it would at the screen's own rate, and between two of them the screen, its compositor and
   its graphics rest. */
const RATE = 15;

/** Where a cubic easing stands `x` of the way: its curve read at the place whose x that is, found by halving. */
export function eased([x1, y1, x2, y2]: readonly [number, number, number, number], x: number) {
  const on = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) {
    const s = (low + high) / 2;
    if (on(x1, x2, s) < x) low = s;
    else high = s;
  }
  return on(y1, y2, low);
}

/** A motion's values `at` of the way through its loop. */
export function momentOf({ ease, moments }: Motion, at: number): number[] {
  const next = Math.max(
    1,
    moments.findIndex(([t]) => t > at)
  );
  const [t0, ...from] = moments[next - 1]!;
  const [t1, ...to] = moments[next]!;
  const u = (at - t0) / (t1 - t0);
  const k = typeof ease !== "number" ? eased(ease, u) : ease ? Math.floor(u * ease) / ease : 0;
  return from.map((value, i) => value + (to[i]! - value) * k);
}

/** Sets a layer moving, held at each drawing until the next. */
function set(layer: Element, motion: Motion, start: number): Animation {
  const n = Math.round(motion.loop * RATE);
  const frames = Array.from({ length: n + 1 }, (_, i) => ({
    ...motion.css(...momentOf(motion, Math.min(i, n - 1) / n)),
    easing: "step-end"
  }));
  const playing = layer.animate(frames, {
    duration: motion.loop * 1000,
    iterations: Number.POSITIVE_INFINITY
  });
  playing.startTime = start - (motion.ahead ?? 0) * 1000;
  return playing;
}

/** Where a part's box lies in the card, or in another box of its frame. A unit of the desk, the logo, the press or the
    sun is a length the stylesheet makes of the card's; the plane's is a share of the card. */
const place = (frame: Frame, [x, y, w, h]: Box, within: Box = PLANE) =>
  frame === "plane" || within !== PLANE
    ? {
        left: `${((x - within[0]) / within[2]) * 100}%`,
        top: `${((y - within[1]) / within[3]) * 100}%`,
        width: `${(w / within[2]) * 100}%`,
        height: `${(h / within[3]) * 100}%`
      }
    : {
        left: `calc(var(--${frame}-x) + ${x} * var(--${frame}))`,
        top: `calc(var(--${frame}-y) + ${y} * var(--${frame}))`,
        width: `calc(${w} * var(--${frame}))`,
        height: `calc(${h} * var(--${frame}))`
      };

/** One layer: a still picture of the card's whole box, or of a part's own, and the motion it plays. */
const Layer = (props: { src: string; plays?: string; part?: Part; within?: Part }) => (
  <img
    class={styles.layer}
    src={props.src}
    alt=""
    decoding="async"
    data-plays={props.plays}
    style={
      props.part &&
      place(PARTS[props.part].frame, PARTS[props.part].box, props.within && PARTS[props.within].box)
    }
  />
);
/** The layers of one part, which move as one. */
const Together = (props: {
  plays: Part | "open" | "gold";
  part?: Part;
  within?: Part;
  children: Children;
}) => (
  <span
    class={styles.layer}
    data-plays={props.plays}
    style={
      props.part &&
      place(PARTS[props.part].frame, PARTS[props.part].box, props.within && PARTS[props.within].box)
    }
  >
    {props.children}
  </span>
);
/** A thing that changes color: its day's picture and its sunset's over it. */
const Toned = (props: { day: string; dusk: string }) => (
  <>
    <Layer src={props.day} />
    <Layer src={props.dusk} plays="tone" />
  </>
);

/** The scene is laid in by parts, each once the page has nothing to do: drawn all at once, its pictures held a phone's
    page for a press's worth of time. */
const PARTS_LAID = 3;

function Scene() {
  let scene!: HTMLSpanElement;
  const [laid, setLaid] = createSignal(1);
  onSettled(() => {
    let gone = false;
    let callOff = () => {};
    const playing: Animation[] = [];
    const play = () => {
      Promise.all([...scene.querySelectorAll("img")].map(layer => layer.decode())).then(
        () => {
          if (gone) return;
          // every layer from one clock, so they are all drawn in the same frames
          const start = Number(document.timeline.currentTime ?? 0);
          for (const layer of scene.querySelectorAll<HTMLElement>("[data-plays]"))
            for (const motion of MOTIONS[layer.dataset.plays!] ?? [])
              playing.push(set(layer, motion, start));
          scene.dataset.shown = "";
        },
        () => {
          /* a layer that never came: the still picture stays */
        }
      );
    };
    const lay = (part: number) => {
      callOff = whenIdle(() => {
        if (part > PARTS_LAID) return play();
        setLaid(part);
        lay(part + 1);
      });
    };
    lay(2);
    return () => {
      gone = true;
      callOff();
      // one that never ends keeps its layer, and every element of the page the layer stood in, once that page is left
      for (const motion of playing) motion.cancel();
    };
  });
  return (
    <span ref={scene} class={styles.scene}>
      <Layer src={sky} />
      <Layer src={dawn} plays="dawn" />
      <Together plays="gold">
        <Layer src={dusk} />
        <Layer src={sun} plays="sun" part="sun" />
      </Together>
      <Together plays="cloud1" part="cloud1">
        <Toned day={cloud1Day} dusk={cloud1Dusk} />
      </Together>
      <Together plays="cloud2" part="cloud2">
        <Toned day={cloud2Day} dusk={cloud2Dusk} />
      </Together>
      <Together plays="cloud3" part="cloud3">
        <Toned day={cloud3Day} dusk={cloud3Dusk} />
      </Together>
      <Together plays="birds" part="birds">
        <Toned day={birdsDay} dusk={birdsDusk} />
        <Together plays="wing1" part="wing1" within="birds">
          <Toned day={wing1Day} dusk={wing1Dusk} />
        </Together>
        <Together plays="wing2" part="wing2" within="birds">
          <Toned day={wing2Day} dusk={wing2Dusk} />
        </Together>
      </Together>
      <Show when={laid() > 1}>
        <Toned day={frontDay} dusk={frontDusk} />
        <Layer src={cursor} plays="cursor" part="cursor" />
        <Layer src={steam1} plays="steam1" part="steam1" />
        <Layer src={steam2} plays="steam2" part="steam2" />
      </Show>
      <Show when={laid() > 2}>
        <Layer src={words} />
        <Layer src={arrow} plays="arrow" part="arrow" />
        <Together plays="open" part="lids">
          <Layer src={eye} />
          <Layer src={iris} plays="iris" part="iris" within="lids" />
          <Layer src={lids} />
        </Together>
        <Layer src={shut} plays="shut" part="shut" />
      </Show>
    </span>
  );
}

/** What ListAd hands the pointer to once this is here. */
export interface Eye {
  follow: (e: PointerEvent) => void;
  /** the pointer left, or a finger lifted */
  leave: (e: PointerEvent) => void;
}

export default function AdScene(props: { eye: (eye: Eye) => void }) {
  const clip = createUniqueId();
  let whole: SVGGElement | undefined;
  let pupil: SVGGElement | undefined;
  /* where the iris looks, where it is on its way there and how fast it moves, in pixels across and down, and the
     pixel it shows */
  const goal = [0, 0];
  const at = [0, 0];
  const speed = [0, 0];
  const shown = [0, 0];
  let frame = 0;
  let last = 0;
  /* the live eye shows while it follows; once the pointer has left and the iris looks ahead again, the picture's does */
  let live: SVGSVGElement | undefined;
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
    pupil?.setAttribute("transform", `translate(${x * PIXEL} ${y * PIXEL})`);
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
  /* the glide stops where it is; a frame is asked for in the browser alone, so the server, which ends the component
     too, has none to cancel */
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
    const box = whole?.getBoundingClientRect();
    if (!box?.width) return;
    away = false;
    live?.setAttribute("data-follows", "");
    const dx = e.clientX - box.left - box.width / 2;
    const dy = e.clientY - box.top - box.height / 2;
    look(irisToward(dx, dy, box.width * REACH));
  };
  /* a finger's press is drawn first: a press on the ad opens its page, and the eye can wait a frame */
  const follow = (e: PointerEvent) => {
    if (e.pointerType !== "touch") toward(e);
    else requestAnimationFrame(() => setTimeout(() => toward(e)));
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
  onCleanup(() => {
    halt();
    clearTimeout(resting);
  });
  onSettled(() => props.eye({ follow, leave }));
  return (
    <>
      <Show when={!reducedMotion()}>
        <Scene />
      </Show>
      {/* the live eye over the logo's, in the logo's frame */}
      <svg
        ref={live}
        class={styles.live}
        viewBox="0 0 160 26"
        preserveAspectRatio="xMinYMid meet"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={clip}>
            <path d={GROUND} />
          </clipPath>
        </defs>
        <g ref={whole}>
          <path fill="#c1d0f8" d={GROUND} />
          <path fill="#fff" d={WHITE} />
          <g clip-path={`url(#${clip})`}>
            <g ref={pupil}>
              <path fill="#1f4ae3" d={IRIS} />
              <path fill="#578eff" d={LOWER} />
              <path fill="#0a1436" d={PUPIL} />
              <path fill="#fff" d={GLINT} />
              <path fill="#b3eaff" d={SPARK} />
            </g>
          </g>
          <path fill="#121c3b" fill-rule="evenodd" d={OUTLINE} />
        </g>
      </svg>
    </>
  );
}

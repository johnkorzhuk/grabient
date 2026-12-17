import { t } from "@grabient/i18n";
import hidden from "@grabient/ui/hidden.module.css";
import { Label } from "@grabient/ui/Label.tsx";
import { reducesNow } from "@grabient/ui/motion.ts";
import { createUniqueId, onCleanup } from "solid-js";
import styles from "./ListAd.module.css";
import scene from "./pixeleye/scene.svg?url";
import still from "./pixeleye/scene-still.svg?url";

/* The ad in a palette list's first cell and before the editor's similar palettes: Pixel Eye's, as its maker drew it
   (16 Dec 2026), on a palette card's footprint, its line saying where it leads and that it is an ad. The drawing is
   one picture that lays itself out at any card's width and plays its own ten-second loop: a pixel computer in a
   meadow, PLAY on its screen before a flashing cursor (its screen's eye left on 16 Dec 2026), while the day turns to sunset and back, with the logo, the headline and the
   press beside it. It moves by its own stylesheet alone. While the pointer or a finger is on the card, the logo's eye
   is drawn here over the picture's and its iris glides toward the pointer, shown at whole pixels; a moment after the
   pointer leaves it looks ahead again and the picture's own eye shows once more. A second picture is the
   same scene held still, shown in its place where the reader asked for less motion (ListAd.module.css); it loads only
   once it shows. The moving picture's own rule for the device's reduced motion is taken out, so the site's setting
   decides alone, as it does for all else that moves (ui/motion.ts). The link names Grabient as the visit's source and
   the ad's place as its content, which Pixel Eye's analytics read, and keeps the referrer the site sends
   (grabient.com) where other links to other sites drop it. */

/** Where the ad stands, which its link tells Pixeleye: the page, and whether it shows a search. */
export type AdPlace =
  | "home"
  | "home-search"
  | "palettes"
  | "palette-search"
  | "saved-palettes"
  | "collections"
  | "collection-search"
  | "saved-collections"
  | "collection"
  | "editor";

/** The ad's address from its place: Grabient as the visit's source, the place as its content. */
export const adHref = (place: AdPlace): string =>
  `https://pixeleye.app/?utm_source=grabient&utm_content=${place}`;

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

/** A list's lead (PaletteFeed's, its placeholder's, a group's): the ad in its first cell, saying where it stands. */
export const adLead = (place: () => AdPlace) => () => <ListAd place={place()} />;

export function ListAd(props: { place: AdPlace }) {
  const clip = createUniqueId();
  let eye: SVGGElement | undefined;
  let iris: SVGGElement | undefined;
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
  const follow = (e: PointerEvent) => {
    const box = eye?.getBoundingClientRect();
    if (!box?.width) return;
    away = false;
    live?.setAttribute("data-follows", "");
    const dx = e.clientX - box.left - box.width / 2;
    const dy = e.clientY - box.top - box.height / 2;
    look(irisToward(dx, dy, box.width * REACH));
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
  return (
    <a class={styles.ad} href={adHref(props.place)} target="_blank" rel="sponsored noopener">
      <span class={styles.art} onPointerDown={follow} onPointerMove={follow} onPointerLeave={leave}>
        <span class={styles.glow} aria-hidden="true" />
        <span class={styles.ground} aria-hidden="true">
          <img
            class={styles.moving}
            src={scene}
            alt=""
            decoding="async"
            loading={props.place === "editor" ? "lazy" : undefined}
          />
          <img class={styles.still} src={still} alt="" decoding="async" loading="lazy" />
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
            <g ref={eye}>
              <path fill="#c1d0f8" d={GROUND} />
              <path fill="#fff" d={WHITE} />
              <g clip-path={`url(#${clip})`}>
                <g ref={iris}>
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
        </span>
        {/* the drawing's words, in the drawing's language */}
        <span class={hidden.text} lang="en">
          Pixel Eye: How good is your eye, really? 5 daily design puzzles. Play now.
        </span>
      </span>
      <span class={styles.line}>
        <span class={styles.site}>pixeleye.app</span>
        <Label>{t("Ad")}</Label>
      </span>
      <span class={hidden.text}>{t("(opens in a new tab)")}</span>
    </a>
  );
}

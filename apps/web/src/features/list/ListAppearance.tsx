import { gradientCss } from "@grabient/engine/css.ts";
import { STEPS_MIN, type Style } from "@grabient/engine/view.ts";
import { t } from "@grabient/i18n";
import { APPEARANCE_OPTIONS, Appearance, styleLabel } from "@grabient/ui/Appearance.tsx";
import { inTurn } from "@grabient/ui/turns.ts";
import { useLocation, useRouter, useSearch } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  untrack,
  useContext
} from "solid-js";
import { rewriteInPlace, rewriteQuietly } from "../../app/navigation.ts";
import { RESTING } from "../../app/water.ts";
import { hexesOf } from "../../lib/palette.ts";
import { paletteId } from "../../lib/words.ts";
import {
  AppearanceContext,
  drafted,
  drawnIn,
  inOrder,
  type ListView,
  readListView,
  rememberView,
  returnedView,
  type ViewDraft,
  viewParams
} from "./appearance.ts";

/* The appearance control in the header's corner on every page that draws palettes as cards: style, steps and angle
   for every card and every mosaic tile at once, through the address, in place. Its swatch and tiles are painted with
   the page's first palette. Resting on a tile previews its style on every card; a press commits it: the cards draw it
   in the frame that answers the press, and the route takes it once that frame is drawn. While Steps or Angle is dragged
   or stepped, the cards draw each value at once from the draft, the address follows quietly, and the route takes the
   value once the change rests or the menu closes. The route drives every link on the page, its metadata, the bar and
   the water: too much to rebuild on every pointer move, or before a press is answered. */

/** The address follows a change at most this often, and the route takes it once it has rested this long. */
const WRITE_MS = 350;
const REST_MS = 500;

export function ListAppearance() {
  const look = useContext(AppearanceContext)!;
  const router = useRouter();
  const location = useLocation();
  const search = useSearch({ strict: false });
  const [open, setOpen] = createSignal(false);
  /* the address's view, and what the menu and the cards show over it: read by each part of the menu */
  const view = createMemo((): ListView => readListView(search() as Record<string, unknown>));
  const shown = createMemo((): ListView => drafted(view(), look.draft()));
  /* the address with a view over the page's own, as the router writes it */
  const href = (patch: Partial<ListView>) =>
    router.buildLocation({
      to: location().pathname,
      search: (prev: Record<string, unknown>) => inOrder(prev, viewParams(patch))
    } as never).publicHref;

  /* the draft as a plain value too: a signal written now reads its old value until the write settles */
  let pending: ViewDraft | null = null;
  /* what the route is taking now: the cards draw it from the draft until the page that has it is drawn */
  let taking: ViewDraft | null = null;
  let since: string | null = null;
  let lastWrite = 0;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  let callOff: (() => void) | undefined;
  const stop = () => {
    callOff?.();
    callOff = undefined;
    clearTimeout(writeTimer);
    clearTimeout(restTimer);
    writeTimer = restTimer = undefined;
  };
  const drop = () => {
    stop();
    since = null;
    if (pending || taking) {
      pending = taking = null;
      look.setDraft(null);
    }
  };
  /* the route takes the draft, and the draft goes once the page is drawn with it: let go before, the cards would turn
     back to the old view for the moment between. A draft set back to the route's own value leaves the route nothing to
     take, so the address is written here. */
  const settle = () => {
    if (!pending) return;
    const to = href(pending);
    const given = pending;
    stop();
    since = null;
    pending = null;
    taking = given;
    rewriteQuietly(to);
    const taken = () => {
      if (taking !== given) return;
      taking = null;
      if (pending) since = location().href;
      else look.setDraft(null);
    };
    if (to === location().publicHref) taken();
    else router.navigate({ href: to, replace: true, resetScroll: false }).then(taken, taken);
  };
  const writeQuietly = () => {
    writeTimer = undefined;
    if (!pending) return;
    lastWrite = Date.now();
    rewriteQuietly(href(pending));
  };
  const draw = (next: ViewDraft) => {
    // a move of the route's that is this control's own leaves the page where it was
    if (!taking) since ??= location().href;
    pending = { ...taking, ...pending, ...next };
    look.setDraft(pending);
  };
  /* a choice made at once: drawn by the frame that answers its press, and the route's after it */
  const choose = (next: ViewDraft) => {
    look.setPeek(null);
    draw(next);
    stop();
    callOff = inTurn(settle, true);
  };
  const change = (next: ViewDraft) => {
    draw(next);
    writeTimer ??= setTimeout(writeQuietly, Math.max(0, WRITE_MS - (Date.now() - lastWrite)));
    clearTimeout(restTimer);
    restTimer = setTimeout(settle, REST_MS);
  };
  /* the page left another way while a value waited (Back, Forward): the value stays with the page it was set on */
  createEffect(
    () => location().href,
    now => {
      if (since && now !== since) drop();
    }
  );
  /* the tab remembers the view this page is drawn in, for the next page that draws palettes. A list that Back or
     Forward returned to first takes the choices made since it was left, in the entry it has: its own address would
     otherwise put them out of the tab's memory */
  createEffect(view, own => {
    const taken = returnedView(own);
    // the address is read as it stands, as a press reads it
    if (taken) rewriteInPlace(untrack(() => href(taken)));
    /* with no connection a palette's address is drawn over the kept document of a list, whose view that is not */ else if (
      !paletteId(untrack(location).pathname.slice(1))
    )
      rememberView(own);
  });
  onCleanup(drop);
  /* a press that comes before the route has a choice finds it settled, so a link leads on from the page as it is now */
  onSettled(() => {
    const first = (e: Event) => {
      if (callOff && !(e.target as Element).closest("#appearance-menu")) settle();
    };
    document.addEventListener("click", first, true);
    return () => document.removeEventListener("click", first, true);
  });

  const chosen = () => {
    const v = shown();
    return v.style !== "auto" || v.steps !== "auto" || v.angle !== "auto";
  };
  const reset = () => choose({ style: "auto", steps: "auto", angle: "auto" });
  /* the page's first palette as the list draws it; until the page has one, the resting colors at the chosen angle. Read
     by the swatch and by every tile */
  const paint = createMemo((): { hexes: readonly string[]; style: Style; angle: number } => {
    const first = look.first();
    if (first) {
      const drawn = drawnIn(first, view(), look.draft());
      const hexes = hexesOf(drawn);
      if (hexes.length) return { hexes, style: drawn.style, angle: drawn.angle };
    }
    const v = shown();
    return {
      hexes: RESTING,
      style: v.style === "auto" ? "linearGradient" : v.style,
      angle: v.angle === "auto" ? 90 : v.angle
    };
  });
  const summary = () => {
    const v = shown();
    const parts: string[] = [];
    if (v.steps !== "auto")
      parts.push(t("{count, plural, one {# step} other {# steps}}", { count: v.steps }));
    if (v.angle !== "auto") parts.push(`${v.angle}°`);
    return parts.join(" · ");
  };
  /* a field's value is the route's as the menu goes; a choice on its way there goes in its own turn, which the menu's
     going does not wait for. One whose page Back has led on from stays with that page */
  const close = (left?: boolean) => {
    look.setPeek(null);
    if (left) drop();
    else if (!callOff) settle();
    setOpen(false);
  };
  return (
    <Appearance
      swatch={gradientCss(paint().hexes, look.peek() ?? paint().style, paint().angle)}
      label={styleLabel(shown().style)}
      summary={summary()}
      open={open()}
      onToggle={() => {
        if (open()) close();
        else {
          look.setPeek(null);
          setOpen(true);
        }
      }}
      menu={{
        options: APPEARANCE_OPTIONS,
        auto: true,
        style: shown().style,
        steps: shown().steps,
        angle: shown().angle,
        stepsMin: STEPS_MIN,
        bg: style => gradientCss(paint().hexes, style, paint().angle),
        onStyle: style => choose({ style }),
        onSteps: steps => change({ steps }),
        onAngle: angle => change({ angle }),
        onPeek: look.setPeek,
        onReset: chosen() ? reset : undefined,
        onClose: close
      }}
    />
  );
}

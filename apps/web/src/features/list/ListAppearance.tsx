import { decodePalette } from "@grabient/engine/codec.ts";
import { gradientCss } from "@grabient/engine/css.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import {
  EFFECT_KINDS,
  EFFECT_LOOK,
  EFFECT_PLAY,
  EFFECTS,
  type Effect,
  type EffectKind,
  effectAutoAngle
} from "@grabient/engine/effect.ts";
import { STEPS_MIN, type Style } from "@grabient/engine/view.ts";
import { t } from "@grabient/i18n";
import {
  APPEARANCE_OPTIONS,
  Appearance,
  type AppearanceProps,
  type ExtraTile,
  styleLabel
} from "@grabient/ui/Appearance.tsx";
import { BRAND_SUPPLY } from "@grabient/ui/supply.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import { useLocation, useRouter, useSearch } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  Loading,
  lazy,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext
} from "solid-js";
import { rewriteInPlace, rewriteQuietly } from "../../app/navigation.ts";
import { RESTING } from "../../app/water.ts";
import { pictureCss, pictureOf } from "../../lib/picture.ts";
import { loadSoft } from "../../lib/soft-load.ts";
import { paletteId } from "../../lib/words.ts";
import { effectLabel, effectSummary } from "../editor/effect-page.ts";
import {
  AppearanceContext,
  cardEffect,
  cardsDraw,
  chosenEffect,
  drafted,
  drawnIn,
  inOrder,
  type ListView,
  readListView,
  readyCards,
  rememberView,
  returnedView,
  shownEffect,
  type ViewDraft,
  viewParams
} from "./appearance.ts";

/* The appearance control in the header's corner on every page that draws palettes as cards: style, steps and angle
   for every card and every mosaic tile at once, or an effect every card plays (the fluted glass, the blob) with its
   angle and how it plays, through the address, in place. Its swatch and tiles are painted with the page's first
   palette. Resting on a tile previews it on every card; a press commits it: the cards in sight draw it in the frame
   that answers the press, and the route takes it once that frame is drawn. While a field is dragged or stepped, the
   cards draw each value at once from the draft, the address follows quietly, and the route takes the value once the
   change rests or the menu closes. The route drives every link on the page, its metadata, the bar and the water: too
   much to rebuild on every pointer move, or before a press is answered. Each way of drawing keeps what it had while
   another shows: the steps an effect took the place of, and each effect's pace and look, for this document. */

/** The address follows a change at most this often, and the route takes it once it has rested this long. */
const WRITE_MS = 350;
const REST_MS = 500;

/* the effects' pictures come with the menu or an effect, and their fields as they show, never with a list's start: by
   their exports' names, so a page the server drew hydrates them as it stands */
const EffectSwatch = lazy(() => import("./ListEffects.tsx"), { export: "EffectSwatch" });
const EffectFields = lazy(() => import("./ListFields.tsx"), { export: "EffectFields" });

/* what each way of drawing had as the reader turned to another */
const kept: { steps: ListView["steps"]; effects: Partial<Record<EffectKind, Effect>> } = {
  steps: "auto",
  effects: {}
};
/* each effect as it first plays, one object a kind, so a preview of it again draws no card anew */
const fresh: Partial<Record<EffectKind, Effect>> = {};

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
  /* the view with both, as a press finds it */
  const now = (): ListView => drafted(view(), { ...taking, ...pending });
  let since: string | null = null;
  let lastWrite = 0;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let restTimer: ReturnType<typeof setTimeout> | undefined;
  let callOff: (() => void) | undefined;
  /* the effect chosen whose cards' code is on its way */
  let awaited: object | null = null;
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
    awaited = null;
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
  const change = (next: ViewDraft) => {
    draw(next);
    writeTimer ??= setTimeout(writeQuietly, Math.max(0, WRITE_MS - (Date.now() - lastWrite)));
    clearTimeout(restTimer);
    restTimer = setTimeout(settle, REST_MS);
  };
  /* the page left another way while a value waited (Back, Forward): the value stays with the page it was set on */
  createEffect(
    () => location().href,
    at => {
      if (since && at !== since) drop();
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
    return (
      v.style !== "auto" ||
      v.steps !== "auto" ||
      v.angle !== "auto" ||
      v.soft > 0 ||
      v.grain > 0 ||
      v.effect !== null
    );
  };
  /* the effect an effect's tile plays: the list's own where it plays that kind, else the one it last played of it */
  const effectOf = (kind: EffectKind): Effect => {
    const effect = view().effect;
    if (effect?.kind === kind) return effect;
    const was = kept.effects[kind];
    if (was) return was;
    fresh[kind] ??= { kind, ...EFFECT_PLAY, look: EFFECT_LOOK };
    return fresh[kind];
  };
  /* the effect's tile the pointer or the keyboard rests on, whose preview starts once its cards can draw it */
  let resting: EffectKind | null = null;
  const peekStyle = (style: Style | null) => {
    resting = null;
    look.setPeek(style);
  };
  const peekEffect = (kind: EffectKind) => {
    look.setPeek(null);
    resting = kind;
    void readyCards(kind).then(
      () => {
        if (resting === kind) look.peekEffect(effectOf(kind));
      },
      () => {}
    );
  };
  /* a choice made at once: drawn by the frame that answers its press, and the route's after it */
  const choose = (next: ViewDraft) => {
    awaited = null;
    peekStyle(null);
    draw(next);
    stop();
    callOff = inTurn(settle, true);
  };
  const reset = () => {
    kept.steps = "auto";
    kept.effects = {};
    choose({ style: "auto", steps: "auto", angle: "auto", soft: 0, grain: 0, effect: null });
  };
  /* a style chosen leaves the effect, and gives back the steps it took the place of */
  const chooseStyle = (style: ListView["style"]) => {
    const effect = now().effect;
    if (!effect) return choose({ style });
    kept.effects[effect.kind] = effect;
    choose({ style, effect: null, steps: kept.steps });
  };
  /* an effect chosen takes the steps' place, as it had it; chosen again it lets go, as a style's tile does */
  const chooseEffect = (kind: EffectKind) => {
    const v = now();
    if (v.effect?.kind === kind) return chooseStyle("auto");
    if (v.effect) kept.effects[v.effect.kind] = v.effect;
    else kept.steps = v.steps;
    const make = () => choose(chosenEffect(effectOf(kind)));
    if (cardsDraw(kind)) return make();
    /* the cards keep what they show until they can draw it: a finger, which rests on no tile, picks an effect whose
       code no preview asked for. The last choice made is the one that counts, on the page it was made on */
    const mine = {};
    const path = location().pathname;
    awaited = mine;
    const come = () => {
      if (awaited === mine && location().pathname === path) make();
    };
    void readyCards(kind).then(come, come);
  };
  /* the page's first palette in the list's view, at its own angle where the list sets none (angleUnder turns each
     picture of it); until the page has one, the resting colors at the chosen angle. Read by the swatch and by every
     tile */
  const paint = createMemo(() => {
    const first = look.first();
    const v = shown();
    if (first) {
      const drawn = drawnIn(first, view(), look.draft(), undefined, null);
      const P = decodePalette(drawn.seed);
      if (P)
        return {
          stops: sampleStops(P, Math.max(drawn.steps, P.anchors.length)),
          style: drawn.style,
          angle: drawn.angle,
          soft: v.soft,
          grain: v.grain
        };
    }
    return {
      stops: null,
      style: (v.style === "auto" ? "linearGradient" : v.style) as Style,
      angle: v.angle === "auto" ? 90 : v.angle,
      soft: v.soft,
      grain: v.grain
    };
  });
  /* that palette in a style, with the list's soft and grain: the header's swatch and a style's tile */
  const paintIn = (style: Style) => {
    const p = paint();
    return p.stops
      ? pictureCss(pictureOf(p.stops, { style, soft: p.soft, grain: p.grain }), p.angle)
      : gradientCss(RESTING, style, p.angle);
  };
  /* the angle that palette lies at while it plays an effect: the list's where it sets one, else the palette's own,
     which an effect that stands upright leaves for its own (engine/effect.ts effectAutoAngle: the aurora's tile and
     the header's swatch of it upright on any list, as its cards are once it is chosen) */
  const angleUnder = (effect: Effect) => {
    const angle = paint().angle;
    return shown().angle === "auto" ? effectAutoAngle(effect.kind, angle) : angle;
  };
  /* the effect the cards show, and the page's first palette playing it in its own shape, or until the page has one
     the resting colors': the header's swatch and the effects' tiles, each made once and following what it shows */
  const plays = () => shownEffect(view(), look.draft(), look.peek(), look.peekedEffect());
  const still = (effect: () => Effect | null, gpu?: boolean) => (
    <Show
      when={(() => {
        const seed = look.first()?.seed ?? BRAND_SUPPLY[0]!;
        const P = decodePalette(seed);
        const fx = effect();
        return P && fx ? { palette: P, effect: cardEffect(fx, seed), angle: angleUnder(fx) } : null;
      })()}
    >
      {art => (
        <Loading>
          <EffectSwatch
            effect={art().effect}
            palette={art().palette}
            angle={art().angle}
            gpu={gpu}
          />
        </Loading>
      )}
    </Show>
  );
  const swatchArt = still(plays);
  /* the menu's own are made once it is drawn open (Appearance.tsx), which only the browser does: made with the header
     they would be claimed from the server's page, which holds none of them */
  const extras: readonly ExtraTile[] = EFFECTS.map(kind => ({
    key: kind,
    label: effectLabel(kind),
    get art() {
      return still(
        () => effectOf(kind),
        /* the GPU's still only where the page plays the glass, whose context its cards made already */
        untrack(view).effect?.kind === "glass"
      );
    },
    get chosen() {
      return shown().effect?.kind === kind;
    },
    onChoose: () => chooseEffect(kind),
    /* resting on it plays it on the cards in sight, as the editor's stage plays it, once their pictures of it are ready */
    onPeek: () => peekEffect(kind)
  }));
  /* the menu is made before it is shown: the effect's fields, whose code loads as they are, come with its first
     opening, and stay */
  const met = createMemo<boolean>(was => !!was || open());
  /* a field's value goes to the cards as the address keeps it: a step of 0.05 from 1 is 0.95, not 0.9500000000000001 */
  const fields = () => (
    <Loading>
      <Show when={met() && shown().effect}>
        {effect => (
          <EffectFields
            effect={effect()}
            angle={shown().angle}
            onAngle={angle => change({ angle })}
            onEffect={next => change({ effect: readListView(viewParams({ effect: next })).effect })}
          />
        )}
      </Show>
    </Loading>
  );
  const summary = () => {
    const v = shown();
    /* the blob has no angle */
    const finish = [
      v.soft ? t("Soft {value}", { value: v.soft }) : "",
      v.grain ? t("Grain {value}", { value: v.grain }) : ""
    ];
    if (v.effect)
      return [
        effectSummary(
          v.effect,
          v.effect.kind === "blob" || v.angle === "auto" ? null : v.angle,
          v.effect.look
        ),
        ...finish
      ]
        .filter(Boolean)
        .join(" · ");
    const parts: string[] = [];
    if (v.steps !== "auto")
      parts.push(t("{count, plural, one {# step} other {# steps}}", { count: v.steps }));
    if (v.angle !== "auto") parts.push(`${v.angle}°`);
    if (v.soft) parts.push(t("Soft {value}", { value: v.soft }));
    if (v.grain) parts.push(t("Grain {value}", { value: v.grain }));
    return parts.join(" · ");
  };
  /* a field's value is the route's as the menu goes; a choice on its way there goes in its own turn, which the menu's
     going does not wait for. One whose page Back has led on from stays with that page */
  const close = (left?: boolean) => {
    peekStyle(null);
    if (left) drop();
    else if (!callOff) settle();
    setOpen(false);
  };
  /* the menu's settings as one object whose parts are read as the menu reads them: one written in place is made anew
     with every value the reader sets, and the menu then draws the effect's fields anew under the hand, the field that
     had the keyboard or the pointer gone with them */
  const menu: Omit<AppearanceProps, "floating" | "away"> = {
    options: APPEARANCE_OPTIONS,
    auto: true,
    get style() {
      return shown().style;
    },
    get steps() {
      return shown().steps;
    },
    get angle() {
      return shown().angle;
    },
    /* the blob takes no soft: its field steps aside */
    get soft() {
      const v = shown();
      return v.effect && !EFFECT_KINDS[v.effect.kind].soft ? null : v.soft;
    },
    get grain() {
      return shown().grain;
    },
    stepsMin: STEPS_MIN,
    bg: style => paintIn(style),
    onStyle: chooseStyle,
    onSteps: steps => change({ steps }),
    onAngle: angle => change({ angle }),
    onSoft: soft => change({ soft }),
    onGrain: grain => change({ grain }),
    onPeek: peekStyle,
    get onReset() {
      return chosen() ? reset : undefined;
    },
    extras,
    get extraFields() {
      return fields();
    },
    onClose: close
  };
  return (
    <Appearance
      swatch={plays() ? "transparent" : paintIn(look.peek() ?? paint().style)}
      swatchArt={swatchArt}
      label={shown().effect ? effectLabel(shown().effect!.kind) : styleLabel(shown().style)}
      summary={summary()}
      open={open()}
      onToggle={() => {
        if (open()) close();
        else {
          peekStyle(null);
          setOpen(true);
        }
      }}
      onReach={() => {
        look.reach();
        /* the effects' tiles and every still's code, asked for together rather than each as its picture comes, and
           the blur, for the Soft field */
        void import("./ListEffects.tsx").then(
          m => m.preloadStills(),
          () => {}
        );
        void loadSoft().catch(() => {});
      }}
      menu={menu}
    />
  );
}

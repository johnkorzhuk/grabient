import { K_MAX, K_MIN } from "@grabient/engine";
import { encodePalette } from "@grabient/engine/codec.ts";
import { hexToSrgb, luminance } from "@grabient/engine/color.ts";
import { gradientCss } from "@grabient/engine/css.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import {
  blobShapeOf,
  blobStillKey,
  EFFECTS,
  effectBare,
  fxLookOf,
  fxStillKey,
  isVectorKind,
  type VectorKind
} from "@grabient/engine/effect.ts";
import { glassColors } from "@grabient/engine/glass-colors.ts";
import type { Palette } from "@grabient/engine/palette.ts";
import { stopNear } from "@grabient/engine/strip.ts";
import { effectSoftShare, GRAIN_MAX, resolveSize, type Size } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import { announce } from "@grabient/ui/announce.ts";
import { BackToTop } from "@grabient/ui/BackToTop.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { keepKeyboard } from "@grabient/ui/dismiss.ts";
import {
  type Format,
  FormatStrip,
  type StripMaking,
  SWATCH_CHIPS
} from "@grabient/ui/FormatStrip.tsx";
import { createFlashGuard } from "@grabient/ui/flash.ts";
import { HexField } from "@grabient/ui/HexField.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { Keyframes } from "@grabient/ui/Keyframes.tsx";
import { keyRow } from "@grabient/ui/keymap.ts";
import { matches, rowKeys, typing } from "@grabient/ui/keys.ts";
import { Like } from "@grabient/ui/Like.tsx";
import { reducesNow } from "@grabient/ui/motion.ts";
import { createHold } from "@grabient/ui/press.ts";
import { SizeControl } from "@grabient/ui/SizeControl.tsx";
import { StopStrip } from "@grabient/ui/StopStrip.tsx";
import { tooltip } from "@grabient/ui/Tooltip.tsx";
import { size, space } from "@grabient/ui/tokens.ts";
import { useLocation, useRouter } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Loading,
  lazy,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext
} from "solid-js";
import { signInUnavailable, unreachable } from "../../app/connection.ts";
import { ShellContext } from "../../app/shell.ts";
import { toast } from "../../app/toast.ts";
import { type PaletteView, relTo } from "../../lib/page-meta.ts";
import { GRAIN_IMAGE, pictureCss, pictureOf } from "../../lib/picture.ts";
import { shownError } from "../../lib/query.ts";
import {
  countDue,
  likeCount,
  liked,
  noteCounts,
  readLikeCounts,
  toggleLike
} from "../account/likes.ts";
import { similarHref } from "../gallery/similar.ts";
import { rememberedView } from "../list/appearance.ts";
import { useInEditor } from "../palette-use/use.ts";
import { createSelectionScreen } from "../selection/SelectionScreen.tsx";
import {
  loadSelection,
  roomNote,
  selected,
  selection,
  toggle as toggleSelected
} from "../selection/selection.ts";

import { endBoot } from "./boot.ts";
import { Actions, AxisRow } from "./Controls.tsx";
import { Corner, type Panel } from "./Corner.tsx";
import styles from "./Editor.module.css";
import { holdCorner } from "./EditorCorner.tsx";
import { createPaletteEditor, type PaletteEditor } from "./editor.ts";
import { effectUnderCss } from "./effect-under.ts";
import { FilePicture } from "./FilePicture.tsx";
import {
  clipAddress,
  copyFormat,
  copyLink,
  effectCopyFormats,
  NO_IMAGE_CLIPBOARD,
  NO_VIDEO_HERE,
  STRIP_COPY,
  STRIP_FILES,
  saveFormat,
  stageFileFormats,
  stageLinkFormats,
  type Taken
} from "./formats.ts";
import { GlassLayer } from "./GlassLayer.tsx";
import { followAddress, pageAt } from "./history.ts";
import { editorBindings, keyOf } from "./keys.ts";
import { savedLook } from "./look.ts";
import { effectName, paletteName } from "./name.ts";
import { factsOf, keepFacts, NARROW, type PaletteData, paletteTitle, Sheet } from "./page.ts";
import { createRest, type Rest } from "./rest.ts";
import { createPaletteSave, type PaletteSave } from "./save.ts";

/* The editor, at a palette's address. A side that never leaves the window holds the controls: the keyframes, then
   lightness, chroma and hue, each its numbers over its plot, then the actions and the hex of a keyframe held alone.
   Beside it is what the page scrolls: the picture, the first screen, with the strip of the palette's colors along its
   foot, then the sheet, whose name's row shows under the strip at rest. As the page scrolls the sheet comes up over the
   picture, which keeps its place, and the strip comes up with it to the header, where it stays as the page's bar. The
   side can be put away (the panel press in the header's corner, or \), and then a rail of the keyframes stands between
   the picture and the strip. Under 900px there is no room for a side: the controls follow the strip in the page's
   own scroll. */

/* a window this low or lower shows nothing of the sheet under the first screen (the styles' own max-height) */
const LOW = 560;
/* The glass's drawing and its player come when the reader turns the glass on. */
/* The account's collections come with the first palette selected: no page needs them before. */
/* The blob comes when the reader chooses it, never with the editor's first load. */
const BlobLayer = lazy(() => import("./BlobLayer.tsx").then(m => ({ default: m.BlobLayer })));
/* the vector effects' layer comes with one of them, never with the editor's first load */
const FxLayer = lazy(() => import("./FxLayer.tsx").then(m => ({ default: m.FxLayer })));
const AddToCollection = lazy(() =>
  import("./Collect.tsx").then(m => ({ default: m.AddToCollection }))
);
const SaveSelection = lazy(() => import("./Collect.tsx").then(m => ({ default: m.SaveSelection })));
/* the plots' height where the controls follow the strip, and the least and most beside the page */
const PLOT_FLOW = 132;
const PLOT_LEAST = 96;
const PLOT_MOST = 220;
/* how soon after a press that turned the palette its new name is the press's to say: a page's undo lands later */
const TURN_SAID_MS = 1500;
/* a field typed in on a touch screen: how far down the window it may stand and be over any keyboard, the room the side
   gives its rows to rise there (more than any keyboard is tall), and the least a row keeps under the side's top */
const OVER_KEYS = 1 / 3;
const TYPING_ROOM = "60dvh";
const LIFT_GAP = space.s4;

/** Whether the window answers a media query, followed while the calling component is mounted. */
function createMedia(query: string) {
  const media = matchMedia(query);
  const [matches, setMatches] = createSignal(media.matches);
  const follow = (event: MediaQueryListEvent) => setMatches(event.matches);
  media.addEventListener("change", follow);
  onCleanup(() => media.removeEventListener("change", follow));
  return matches;
}

/** The side's panel: shown or put away, kept in this browser. A window 900px wide or less has no side to put away. */
function createPanel(narrow: () => boolean): Panel {
  const KEY = "grabient-panel";
  const stored = () => {
    try {
      return localStorage.getItem(KEY) !== "0";
    } catch {
      return true;
    }
  };
  const [pref, setPref] = createSignal(stored());
  const open = () => pref() || narrow();
  return {
    open,
    toggle() {
      const on = !open();
      setPref(on);
      try {
        if (on) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, "0");
      } catch {
        /* a browser that keeps no site data: the choice lasts as long as the page */
      }
    }
  };
}

/** The editor over the palette the route names. It mounts in the browser over the page the server sent. */
export default function Editor(props: { data: PaletteData }) {
  const router = useRouter();
  const location = useLocation();
  const shell = useContext(ShellContext)!;
  const first = untrack(() => props.data);
  keepFacts(first);
  /* what Random keeps and the selection are the address's alone: the route's data never carries them */
  const e = createPaletteEditor(
    pageAt(untrack(location)) ?? first.page,
    untrack(location).state as { edits?: unknown; opened?: unknown }
  );
  const rest = createRest();
  rest.opened(first.page.seed);
  /* the styles' own answers, so the parts drawn and the rules that lay them out never disagree */
  const narrow = createMedia(`(max-width: ${NARROW}px)`);
  const panel = createPanel(narrow);
  holdCorner(() => <Corner editor={e} panel={panel} />);
  const address = followAddress(e, router, location, page => rest.opened(page.seed));
  const save = createPaletteSave({
    seed: e.seed,
    opened: e.openedSeed,
    saved: seed => {
      e.setOpenedSeed(seed);
      address.keep();
    },
    key: () => keyOf("save")
  });
  const drawn = () => ({ seed: e.seed(), style: e.style(), steps: e.steps(), angle: e.angle() });
  /* the selection's export screen, in the page's place while the address says `selection` */
  const chosen = createSelectionScreen({
    note: toast,
    save: () => (
      <Loading>
        <SaveSelection />
      </Loading>
    )
  });
  /* the side put away by its key with the keyboard in it: the keyboard goes to the header's press to bring it back */
  const togglePanel = () =>
    keepKeyboard(panel.toggle, () =>
      document.querySelector<HTMLElement>(`button[aria-label="${CSS.escape(t("Show panel"))}"]`)
    );
  /* The frame keeps the keys and the palettes a page hands in last, so these come after the screen's and stand for
     both: while the screen stands the editor's keys rest, Escape closes it and the bar carries the selection. */
  shell.keys(() => [
    ...editorBindings(e, {
      live: () => !chosen.open(),
      togglePanel,
      save,
      settle: address.settle
    }),
    { key: "Escape", label: msg("Close selection"), run: chosen.close, when: chosen.open }
  ]);
  shell.paint(() => (chosen.open() ? selection() : [drawn()]));

  /* an admin's Save from inside a field (a hex being typed), where the page's keys rest: the field lets go, which
     commits it, then Save; never the browser's own Save page. The selection's fields have no palette to save. */
  onSettled(() => {
    const saveRow = keyRow("save");
    const onKey = (event: KeyboardEvent) => {
      if (!save.admin() || chosen.open() || !typing(event.target) || !saveRow) return;
      if (!rowKeys(saveRow).some(k => matches(event, k))) return;
      event.preventDefault();
      (event.target as HTMLElement).blur();
      setTimeout(() => void save.save(), 0);
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  });
  /* the page's end never stretches with a finger: what is pinned (the strip, a phone's foot) would part from it */
  onSettled(() => {
    const root = document.documentElement;
    const was = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = "none";
    return () => {
      root.style.overscrollBehaviorY = was;
    };
  });
  /* The count the server read with the page, kept at its age as a list keeps its cards' counts: a press moves it at
     once, offline too, and a count this browser's own like left since stands over an older copy of the page. */
  onSettled(() => {
    const facts = first.facts;
    if (facts?.likes !== undefined && facts.readAt !== undefined)
      noteCounts([{ seed: first.page.seed, likes: facts.likes }], facts.readAt);
  });
  /* how many like the palette on screen, asked once it has rested: a held key makes many palettes a second. A count
     read lately, as a palette an undo returns to has, is no ask and lengthens no wait. */
  createEffect(e.seed, seed => {
    rest.is(seed);
    const timer = setTimeout(() => {
      if (!countDue(seed)) return;
      rest.asked(seed);
      void readLikeCounts([seed]).catch(() => {});
    }, rest.left());
    return () => clearTimeout(timer);
  });
  /* The tab says what the route's head wrote from the facts its page was read with. An answer that lands after that
     read names the palette there too, once the router has written the title it had. */
  createEffect(
    () => {
      const data = props.data;
      const late = data.facts ? undefined : factsOf(data.page.seed);
      return late?.written ? paletteTitle(data.page, late) : undefined;
    },
    title => {
      if (!title) return;
      const timer = setTimeout(() => {
        document.title = title;
      });
      return () => clearTimeout(timer);
    }
  );
  /* the check's state is this browser's selection, read once the page is live */
  onSettled(loadSelection);
  onSettled(endBoot);

  /* the palette as a copy or a download takes it: the effect while one plays, moving or held as it plays */
  const taken = (stage: Size): Taken => ({
    seed: e.seed(),
    style: e.style(),
    steps: e.steps(),
    angle: e.angle(),
    soft: e.softIn(e.effects.kind()),
    grain: e.grain(),
    size: e.size(),
    pixels: resolveSize(e.size(), stage),
    stops: e.stopsTaken(),
    effect: e.effect(),
    /* an effect draws no gradient, so its copy's name says no style */
    name: e.effect() ? effectName(e) : name()
  });
  const used = (action: "copy" | "download", format: string) =>
    useInEditor(action, format, e.openedSeed(), drawn());
  /* the heart: the count for everyone, the press for an account, saved in the view on screen and the look it plays
     there; signed out it leads to sign in, and a refusal says why. The page's own palette shows the count the server
     read with it from its first frame, before the page notes it */
  const heart: Heart = {
    liked: () => liked(e.seed()),
    count: () => likeCount(e.seed(), e.seed() === first.page.seed ? (first.facts?.likes ?? 0) : 0),
    toggle() {
      const { seed, ...view } = drawn();
      /* the look keeps the soft and the grain beside the effect, so Saved draws the palette as it was saved */
      const look = savedLook(seed, { ...view, soft: e.soft(), grain: e.grain() }, e.effect());
      toggleLike(seed, !liked(seed), { view, look }).catch((reason: unknown) =>
        toast(shownError(reason, msg("Couldn't save the palette.")))
      );
    }
  };
  const facts = () =>
    factsOf(e.seed()) ?? (e.seed() === props.data.page.seed ? props.data.facts : null);
  /* the server's heading is the page's while its palette, style, steps and effect are: a written title names the
     palette drawn as it was saved, which a turn of its angle leaves standing, and its colors' name says the style or
     the effect it is drawn as */
  const own = () =>
    e.seed() === first.page.seed &&
    e.style() === first.page.view.style &&
    e.steps() === first.page.view.steps &&
    (e.effects.kind() ?? null) === (first.page.effect?.kind ?? null);
  const heading = () => (own() ? first.heading : undefined);
  /* the palette the server's page opened, as its files, while the editor draws it as it opened: the picture under the
     paint an image search indexes. One the browser opened later, a size, or an edit has none, so no edit asks for one. */
  const file = () => {
    const { seed, view } = first.page;
    const alt = first.meta?.imageAlt;
    return alt &&
      !view.size &&
      !e.size() &&
      e.seed() === seed &&
      e.style() === view.style &&
      e.steps() === view.steps &&
      e.angle() === view.angle
      ? { seed, view, alt }
      : undefined;
  };
  /* the name the page shows for the palette, read once a change by the sheet's name row, the picture's caption and the
     press to palettes like it */
  const name = createMemo(() => paletteName(e, heading(), facts()));
  /* a press that turned the palette into another at once tells a screen reader, once, the name the page shows for it
     now; a drag's palettes are named only as they are drawn */
  let said = 0;
  createEffect(
    () => [e.seed(), heading(), facts()],
    () => {
      const at = e.turnedAt();
      if (at === said || performance.now() - at >= TURN_SAID_MS) return;
      said = at;
      announce(untrack(name));
    }
  );
  return (
    <>
      <Page
        editor={e}
        panel={panel}
        narrow={narrow}
        save={save}
        rest={rest}
        facts={facts}
        frames={first.frames}
        name={name}
        file={file}
        opened={e.openedSeed}
        taken={taken}
        used={used}
        heart={heart}
        chosen={chosen}
      />
      {chosen.screen()}
    </>
  );
}

interface Heart {
  liked: () => boolean;
  count: () => number;
  toggle: () => void;
}
interface PageProps {
  editor: PaletteEditor;
  panel: Panel;
  /** the window has no room for a side: the controls follow the strip */
  narrow: () => boolean;
  save: PaletteSave;
  rest: Rest;
  facts: () => PaletteData["facts"];
  frames: PaletteData["frames"];
  /** the palette's name as the page shows it (name.ts) */
  name: () => string;
  /** the server's palette as its files, while it is drawn as its page opened (FilePicture) */
  file: () => { seed: string; view: PaletteView; alt: string } | undefined;
  opened: () => string;
  taken: (stage: Size) => Taken;
  used: (action: "copy" | "download", format: string) => void;
  heart: Heart;
  /** the selection's export screen: while it stands the page steps away, kept as it was for Close */
  chosen: ReturnType<typeof createSelectionScreen>;
}

function Page(props: PageProps) {
  const e = props.editor;
  let page!: HTMLElement;
  let stage: HTMLElement | undefined;
  let rail: HTMLElement | undefined;
  const [band, setBand] = createSignal<number | null>(null);
  /* the stage's own pixels: Auto's size, and what an auto side follows */
  const [stageSize, setStageSize] = createSignal<Size>({ width: 800, height: 400 });
  props.chosen.sized(stageSize);
  const narrow = props.narrow;
  /* a window too low for the sheet's name under the first screen: the styles put its row away, and the height the
     sheet reports for it must not bring it back */
  const low = createMedia(`(max-height: ${LOW}px)`);
  /* the side stands beside the page, or its rows follow the strip */
  const sided = () => props.panel.open() || narrow();
  const railed = () => !props.panel.open() && !narrow();
  /* The page's scroll, read once a frame: it has left its rest; the sheet's name has come up a press and a gap, clear
     of the press at the page's corner; the strip is at its place under the header, so the picture is covered; and which
     of the two screens is nearer, for the press that leads to the other. */
  const [moved, setMoved] = createSignal(false);
  const [raised, setRaised] = createSignal(false);
  const [docked, setDocked] = createSignal(false);
  const [nearer, setNearer] = createSignal(false);
  const reach = () => (stage?.offsetHeight ?? 0) + (rail?.offsetHeight ?? 0);
  onSettled(() => {
    let frame = 0;
    /* a press over the picture and the gap under it: as tall as a finger needs where a finger is the pointer */
    const lift =
      (matchMedia("(pointer: coarse)").matches ? size.touch : size.controlBig) + space.s2;
    const read = () => {
      frame = 0;
      const y = scrollY;
      const far = reach();
      setMoved(y > 1);
      setRaised(y >= lift);
      setDocked(far > 0 && y >= far - 1);
      setNearer(far > 0 && y > far / 2);
    };
    const soon = () => {
      frame ||= requestAnimationFrame(read);
    };
    /* The observer's first report, after the first layout, reads the scroll, so nothing here forces a layout; a
       page that changes size has another reach. It is read in the next frame: a write in the observer's own callback
       lays the page out again while the browser is still telling of the last layout, which it reports as an error. */
    const sizes = new ResizeObserver(soon);
    sizes.observe(page);
    addEventListener("scroll", soon, { passive: true });
    return () => {
      sizes.disconnect();
      removeEventListener("scroll", soon);
      cancelAnimationFrame(frame);
    };
  });
  const go = (top: number) => scrollTo({ top, behavior: reducesNow() ? "auto" : "smooth" });
  /* What stands under the first screen comes once the first screen stands. Beside the page the sheet's name shows
     under the picture and sizes it, so there the sheet is the first screen's own and comes with it, its code with the
     editor's (page.ts). */
  const [late, setLate] = createSignal(!untrack(narrow));
  onSettled(() => {
    if (untrack(late)) return;
    if (typeof requestIdleCallback === "function") {
      const id = requestIdleCallback(() => setLate(true), { timeout: 1000 });
      return () => cancelIdleCallback(id);
    }
    const id = setTimeout(() => setLate(true), 50);
    return () => clearTimeout(id);
  });
  return (
    <main
      ref={page}
      id="main"
      class={styles.page}
      hidden={props.chosen.open()}
      data-alone={sided() ? undefined : ""}
      data-railed={railed() ? "" : undefined}
      data-beside-scrollbar=""
      style={band() !== null && !narrow() && !low() ? { "--peek": `${band()}px` } : undefined}
    >
      {/* the parts stand in the order they are read and the keyboard walks them: beside the page the side comes first;
          where its rows follow the strip, after the strip */}
      <Show when={sided() && !narrow()}>
        <Side {...props} narrow={false} />
      </Show>
      <div class={styles.scrolled}>
        <Stage
          {...props}
          moved={moved()}
          raised={raised()}
          docked={docked()}
          stage={stageSize()}
          onStage={setStageSize}
          ref={el => {
            stage = el;
          }}
        />
        <Show when={railed()}>
          <Rail
            editor={e}
            panel={props.panel}
            out={docked()}
            ref={el => {
              rail = el;
            }}
          />
        </Show>
        <Strip
          editor={e}
          narrow={narrow()}
          marked={sided()}
          onCopy={() => props.used("copy", "hex")}
        />
        {/* where the controls follow the strip they are under the first screen, and come with the sheet */}
        <Show when={narrow() && late()}>
          <Side {...props} narrow />
        </Show>
        <Show when={late()}>
          <Loading>
            <Sheet
              editor={e}
              rest={props.rest}
              facts={props.facts}
              frames={props.frames}
              name={props.name}
              opened={props.opened}
              taken={() => props.taken(stageSize())}
              used={props.used}
              resting={!raised()}
              clear={docked()}
              onBand={height => setBand(height)}
              actions={<Tools editor={e} heart={props.heart} paper />}
              selection={props.chosen.press()}
            />
          </Loading>
        </Show>
      </div>
      <BackToTop
        shown={!narrow() || docked()}
        resting={!docked()}
        down={!nearer()}
        raised={selection().length > 0}
        onDown={() => go(reach())}
        onUp={() => go(0)}
      />
      {/* a phone's sheet has the way into the selection at the page's corner, as a list has, once the page has moved:
          at rest the picture's own presses hold it */}
      <span class={styles.floats} data-away={moved() ? undefined : ""} inert={!moved()}>
        {props.chosen.float()}
      </span>
    </main>
  );
}

/** The palette's own presses: the heart, the way into the selection once it holds something, and the check that puts
    the palette in it, with Add to collection under the check once it is in. Over the picture they are glass, and on a
    touch screen the heart and the plus wait for a tap on it; Selection, and the check that says the palette is in it,
    stay, as a card keeps its check. In the sheet's head they are the page's own, without the way into the selection,
    which its list's row has. */
function Tools(props: {
  editor: PaletteEditor;
  heart: Heart;
  paper?: boolean;
  chosen?: PageProps["chosen"];
}) {
  const e = props.editor;
  const drawn = () => ({ seed: e.seed(), style: e.style(), steps: e.steps(), angle: e.angle() });
  /* the palette as the selection takes it: as the stage draws it, its soft and grain, and the effect it plays */
  const inLook = () => ({ ...drawn(), soft: e.soft(), grain: e.grain(), effect: e.effect() });
  const chosen = () => selected(inLook());
  /* the palette as a save keeps it: with the look it plays where that says more than its view, its soft and grain in it */
  const saved = () => {
    const at = drawn();
    const look = savedLook(at.seed, { ...at, soft: e.soft(), grain: e.grain() }, e.effect());
    return look ? { ...at, look } : at;
  };
  return (
    <>
      <span class={props.paper ? styles.hung : styles.waits}>
        <Like
          variant={props.paper ? "plain" : "art"}
          size="lg"
          count={props.heart.count()}
          liked={props.heart.liked()}
          onToggle={props.heart.toggle}
          disabled={signInUnavailable()}
        />
      </span>
      {props.chosen?.press()}
      <span
        class={[styles.stack, { [styles.waits]: !props.paper && !chosen() }]}
        data-flat={props.paper ? "" : undefined}
      >
        <Button
          variant={chosen() ? "primary" : props.paper ? "secondary" : "art"}
          icon
          size="lg"
          aria-label={t(chosen() ? msg("Remove from selection") : msg("Add to selection"))}
          tip={t(chosen() ? msg("Remove from selection") : msg("Add to selection"))}
          onClick={() => {
            /* a full selection lets its oldest go to make room, and says how to put it back */
            if (toggleSelected(inLook()) === "made room") toast(roomNote(1));
          }}
        >
          <Icon name={chosen() ? "check" : "plus"} size={15} />
        </Button>
        <Show when={chosen()}>
          <Loading>
            <AddToCollection palette={saved} size="lg" />
          </Loading>
        </Show>
      </span>
    </>
  );
}

/* a picture's lights, for the flash guard: each color's relative luminance, in the order it draws them */
const lights = (paints: readonly { hex: string }[]) =>
  paints.map(p => luminance(hexToSrgb(p.hex) ?? [0, 0, 0]));
/* the colors the glass shows, as the flash guard reads a picture's */
const stopsOf6 = (P: Palette) => glassColors(P).map(hex => ({ hex }));

/** The stage: the artwork with the presses at its corners. The presses are the first screen's: the sheet comes up
    over the picture, so the ones at its foot go as the page leaves its rest, and the palette's own at its top go once
    the sheet's head has them. */
function Stage(
  props: PageProps & {
    moved: boolean;
    raised: boolean;
    docked: boolean;
    stage: Size;
    onStage: (size: Size) => void;
    ref: (el: HTMLElement) => void;
  }
) {
  const e = props.editor;
  let el!: HTMLDivElement;
  /* a finger's tap on the artwork shows its presses, a second tap or a press anywhere else puts them away; a mouse
     always has them */
  const [shown, setShown] = createSignal(false);
  let finger = false;
  /* the artwork never flashes: a press that turns it back waits a moment, the state behind it never does */
  const calm = createFlashGuard(e.shownStops, lights);
  /* the picture with its finish: a soft one blurred from the palette's own colors, held by the flash guard as the
     glass's are, and under a soft effect the gradient its files lay there (effect-under.ts), whatever the gradient was
     set to before the effect was picked; the grain over either */
  const art = () => {
    const kind = e.shownEffect();
    const soft = e.softIn(kind);
    /* at the angle of what shows: an effect's own where it stands upright, the page's under a gradient */
    const angle = e.angleIn(kind);
    if (kind && soft) return effectUnderCss(calmPalette(), kind, angle, soft, e.wide());
    if (!soft)
      return gradientCss(
        calm().map(s => s.paint ?? s.hex),
        e.shownStyle(),
        angle
      );
    const P = calmPalette();
    return pictureCss(
      pictureOf(
        sampleStops(P, Math.max(e.steps(), P.anchors.length)),
        { style: e.shownStyle(), soft },
        e.wide()
      ),
      angle
    );
  };
  /* a soft effect that lets the page through (engine/effect.ts effectBare: the strings on a translucent or clear
     ground) stands on the page: its edges go to the page's ground, as a card's go clear and every file's
     (engine/fx-finish.ts effectUnderlay), not to the gradient */
  const onPage = () => {
    const kind = e.shownEffect();
    return !!kind && !!e.softIn(kind) && effectBare(kind, e.effects.settings(kind).look);
  };
  const under = () => (onPage() ? "var(--color-bg)" : art());
  /* what the picture is to a screen reader: the gradient, or while an effect plays the page's own name for it, which
     names the effect as its title and heading do ("Duotone beige to red sandstone") */
  const label = () => (e.effect() ? props.name() : t("The gradient"));
  /* an effect's soft: its layer blurred by a share of the stage's longer side (engine/view.ts effectSoftShare), its
     edges going to the gradient under it rather than to the page */
  const fxBlur = () => {
    const kind = e.shownEffect();
    const soft = e.softIn(kind);
    return kind && soft ? `blur(${(effectSoftShare(soft) * 100).toFixed(3)}cqmax)` : undefined;
  };
  /* the grain over the picture, the gradient's or an effect's: the tile at full strength at the grain's opacity, so a
     grain being set changes no file and nothing flickers as one comes (lib/picture.ts) */
  const grainLayer = () => (
    <Show when={e.grain()}>
      <span
        class={styles.grain}
        style={{ "background-image": GRAIN_IMAGE, opacity: String(e.grain() / GRAIN_MAX) }}
        aria-hidden="true"
      />
    </Show>
  );
  /* the size a row of the size list is resting on, painted without being set; the stage's cleanup lets it go */
  const [sizePeek, setSizePeek] = createSignal<Size | null | undefined>(undefined, {
    ownedWrite: true
  });
  const drawn = () => {
    const peek = sizePeek();
    if (peek !== undefined) return peek;
    return e.size() ? resolveSize(e.size(), props.stage) : null;
  };
  onSettled(() => {
    const away = (event: PointerEvent) => {
      if (shown() && !el.contains(event.target as Node)) setShown(false);
    };
    document.addEventListener("pointerdown", away, true);
    const sizes = new ResizeObserver(() => {
      if (el.clientWidth)
        props.onStage({ width: Math.round(el.clientWidth), height: Math.round(el.clientHeight) });
    });
    sizes.observe(el);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      sizes.disconnect();
    };
  });
  onCleanup(() => setSizePeek(undefined));
  const copy = async (f: Format) => {
    try {
      await copyFormat(f, props.taken(props.stage));
      props.used("copy", f);
      return true;
    } catch (error) {
      toast(
        error instanceof Error && error.message === NO_IMAGE_CLIPBOARD
          ? t("Images can't be copied here.")
          : t("Couldn't copy the palette.")
      );
      return false;
    }
  };
  const link = async (f: Format) => {
    try {
      await copyLink(f, props.taken(props.stage));
      props.used("copy", `link:${f}`);
      return true;
    } catch {
      toast(t("Couldn't copy the palette."));
      return false;
    }
  };
  const download = (f: Format) =>
    saveFormat(f, props.taken(props.stage)).then(
      () => props.used("download", f),
      () => toast(t("Couldn't download the file."))
    );
  /* The effect's MP4, made in this browser as it is asked for: its making (video-download.ts) and its chip's ring
     (MakingIcon.tsx) come with the first press, never with the page. The chip shows how far along it is, and a press
     on it while it is made stops it, as the stage going does. A making is of the clip on the stage as the press found
     it (its address), so the stage showing another (an edit, another effect, a gradient) stops it too: the ring is only
     ever the stage's own clip's, and no file comes of a clip that is gone from it. */
  const [making, setMaking] = createSignal<StripMaking>();
  const [makingOf, setMakingOf] = createSignal<string>();
  let stopMaking: AbortController | null = null;
  onCleanup(() => stopMaking?.abort());
  const clipNow = () => {
    const p = props.taken(props.stage);
    return p.effect ? clipAddress(p, p.effect) : undefined;
  };
  createEffect(
    () => makingOf() !== undefined && clipNow() !== makingOf(),
    strayed => {
      if (strayed) stopMaking?.abort();
    }
  );
  const downloadClip = async (): Promise<boolean> => {
    /* the stop is the ring's: a press before it shows, as the making's code comes (a double click), does nothing */
    if (stopMaking) {
      if (making()) stopMaking.abort();
      return false;
    }
    const p = props.taken(props.stage);
    const effect = p.effect;
    if (!effect) return false;
    const address = clipAddress(p, effect);
    const stop = new AbortController();
    stopMaking = stop;
    setMakingOf(address);
    try {
      const [clips, ring] = await (import.meta.env.SSR
        ? (new Promise(() => {}) as never)
        : Promise.all([import("./video-download.ts"), import("@grabient/ui/MakingIcon.tsx")]));
      const shown = (done: number) => {
        if (!stop.signal.aborted)
          setMaking({
            format: "mp4",
            done,
            name: ring.makingName("mp4"),
            label: ring.makingLabel("mp4", done),
            Icon: ring.MakingIcon
          });
      };
      shown(0);
      await clips.downloadClip(
        { address, name: `grabient-${p.seed}-${effect.kind}.mp4` },
        shown,
        stop.signal
      );
      props.used("download", "mp4");
      announce(ring.madeLabel("mp4"));
      return true;
    } catch (error) {
      if (!stop.signal.aborted)
        toast(
          error instanceof Error && error.message === NO_VIDEO_HERE
            ? t("This browser can't make videos.")
            : t("Couldn't download the file.")
        );
      return false;
    } finally {
      if (stopMaking === stop) {
        stopMaking = null;
        setMaking(undefined);
        setMakingOf(undefined);
      }
    }
  };
  const similar = () => similarHref(e.seed(), rememberedView());
  /* the fluted glass over the gradient while it plays, its colors held by the flash guard as the gradient's are: a
     held key turns the palette faster than three times a second, and the glass repaints the whole picture */
  const calmPalette = createFlashGuard(e.shownPalette, P => lights(stopsOf6(P)));
  const glassLayer = () => (
    <Show when={e.shownEffect() === "glass"}>
      <GlassLayer
        palette={calmPalette()}
        view={{
          speed: e.effects.settings("glass").speed,
          fps: e.effects.settings("glass").fps,
          angle: e.angleIn("glass"),
          shape: e.effects.settings("glass").look.shape
        }}
      />
    </Show>
  );
  /* the blob over the gradient while it plays, its colors held by the flash guard too; its shape the palette's own
     suggestion until one is set, as choosing it gives, for a tile under the pointer that shows it before it is chosen */
  const blobSettings = () => {
    const s = e.effects.settings("blob");
    return s.look.shape === null ? { ...s, look: { ...s.look, shape: blobShapeOf(e.seed()) } } : s;
  };
  const blobLayer = () => (
    <Show when={e.shownEffect() === "blob"}>
      {/* while its code comes, the still the first screen showed stands in its place (server/blob-still.ts) */}
      <Loading
        fallback={
          <div class={styles.blob}>
            <div
              class={styles.glassStill}
              data-blob-still={blobStillKey(encodePalette(calmPalette()), blobSettings().look)}
            />
          </div>
        }
      >
        <BlobLayer palette={calmPalette()} settings={blobSettings()} />
      </Loading>
    </Show>
  );
  /* a vector effect over the gradient while it plays (EFFECT_KINDS), its colors held by the flash guard as
     well; while its code comes, the still the first screen showed stands in its place (server/fx-still.ts), on the
     page's own ground where the effect's ground lets the page through, as the first screen and the layer lay it
     (Boot.tsx, FxLayer.tsx: without it the gradient under the layer showed through an aurora's clear range from the
     editor's arrival until the layer's code came; John, 17 Nov 2026: "why do i see a lienar gradient flash when the
     page loads?"). One layer
     a kind, each shown by a plain test as the glass's and the blob's are: a layer keeps the kind it was made for (its
     player plays that kind), so another kind is another layer, and nothing reads a kind its condition no longer holds
     while a tile under the pointer turns the picture to another style and back */
  const fxLayerOf = (kind: VectorKind) => (
    <Show when={e.shownEffect() === kind}>
      <Loading
        fallback={
          <div
            class={styles.fx}
            data-bare={effectBare(kind, e.effects.settings(kind).look) ? "" : undefined}
            data-cut={effectBare(kind, e.effects.settings(kind).look) ? "" : undefined}
          >
            <div
              class={styles.glassStill}
              data-fx-still={fxStillKey(
                kind,
                encodePalette(calmPalette()),
                fxLookOf(e.effects.settings(kind).look, e.angleIn(kind))
              )}
              data-fx-stage={fxStillKey(
                kind,
                encodePalette(calmPalette()),
                fxLookOf(e.effects.settings(kind).look, e.angleIn(kind))
              )}
            />
          </div>
        }
      >
        <FxLayer
          kind={kind}
          palette={calmPalette()}
          settings={e.effects.settings(kind)}
          angle={e.angleIn(kind)}
        />
      </Loading>
    </Show>
  );
  /* every vector kind's layer, as EFFECT_KINDS names them */
  const fxLayer = () => <>{EFFECTS.filter(isVectorKind).map(fxLayerOf)}</>;
  return (
    /* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a tap on the artwork shows its presses to a finger; a mouse and the keyboard have them anyway */
    <div
      ref={div => {
        el = div;
        props.ref(div);
      }}
      class={styles.stage}
      data-shown={shown() ? "" : undefined}
      data-out={props.docked ? "" : undefined}
      inert={props.docked}
      onPointerDown={event => {
        finger = event.pointerType === "touch";
      }}
      onClick={event => {
        if ((event.target as Element).closest("a, button, input, [role='dialog']")) return;
        if (finger) setShown(!shown());
      }}
    >
      <Show
        when={drawn()}
        fallback={
          <>
            <Show when={props.file()}>
              {file => (
                <FilePicture
                  class={styles.under}
                  seed={file().seed}
                  view={file().view}
                  alt={file().alt}
                />
              )}
            </Show>
            <div
              class={styles.paint}
              role="img"
              aria-label={label()}
              style={{
                background: under(),
                "--fx-blur": fxBlur()
              }}
            >
              {glassLayer()}
              {blobLayer()}
              {fxLayer()}
              {grainLayer()}
            </div>
          </>
        }
      >
        {size => (
          <div
            class={styles.fitted}
            role="img"
            aria-label={label()}
            style={{
              "--ar": String(size().width / size().height),
              "--w": `${size().width}px`,
              background: under(),
              "--fx-blur": fxBlur()
            }}
          >
            {glassLayer()}
            {blobLayer()}
            {fxLayer()}
            {grainLayer()}
          </div>
        )}
      </Show>
      {/* the name at the picture's foot, on a phone, where the sheet's name row is under the first screen */}
      <p class={styles.caption} dir="auto" aria-hidden="true">
        {props.name()}
      </p>
      {/* the palettes like this one, where a card has its Edit; it goes with the presses beside it */}
      <div class={styles.topStart} data-away={props.raised ? "" : undefined}>
        <span class={styles.waits}>
          <Button
            variant="art"
            icon
            size="lg"
            href={similar()}
            rel={relTo(similar())}
            disabled={unreachable(similar())}
            aria-label={t("Palettes like {name}", {
              name: props.name()
            })}
            tip={t("Similar palettes")}
          >
            <Icon name="search" size={15} />
          </Button>
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the palette's presses, which a fieldset would box */}
      <div
        class={styles.tools}
        data-away={props.raised ? "" : undefined}
        role="group"
        aria-label={t("Palette actions")}
      >
        <Tools editor={e} heart={props.heart} chosen={props.chosen} />
      </div>
      <div class={styles.bottomStart} data-away={props.moved ? "" : undefined}>
        <span class={styles.waits}>
          <SizeControl
            value={e.size()}
            auto={props.stage}
            onChange={size => {
              setSizePeek(undefined);
              e.setSize(size);
            }}
            onPeek={setSizePeek}
          />
        </span>
      </div>
      <div class={styles.bottomEnd} data-away={props.moved ? "" : undefined}>
        <span class={styles.waits}>
          <FormatStrip
            size="lg"
            variant="art"
            copy={e.effect() ? effectCopyFormats(e.effect()!) : STRIP_COPY}
            download={e.effect() ? stageFileFormats(e.effect()!.kind) : STRIP_FILES}
            swatches={SWATCH_CHIPS}
            link={e.effect() ? stageLinkFormats(e.effect()!.kind) : STRIP_FILES}
            onCopy={copy}
            onDownload={f => (f === "mp4" ? downloadClip() : void download(f))}
            making={making()}
            onLink={link}
          />
        </span>
      </div>
    </div>
  );
}

/** The keyframe rail, while the side is away: between the picture and the strip. Holding a keyframe brings the side
    back, where its numbers are. */
function Rail(props: {
  editor: PaletteEditor;
  panel: Panel;
  out: boolean;
  /** the rail's box while it stands, for the page to measure */
  ref: (el: HTMLElement | undefined) => void;
}) {
  const e = props.editor;
  let rail!: HTMLDivElement;
  onCleanup(() => props.ref(undefined));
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
      ref={div => {
        rail = div;
        props.ref(div);
      }}
      class={styles.railDock}
      data-out={props.out ? "" : undefined}
      inert={props.out}
    >
      <div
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
              ref={tooltip(() =>
                t("Keyframe {number} · {hex}", { number: i + 1, hex: stop().hex })
              )}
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
    </div>
  );
}

/** The strip of the palette's colors: the first screen's foot, which comes up with the sheet and is the page's bar
    from there. */
function Strip(props: {
  editor: PaletteEditor;
  narrow: boolean;
  /** the held keyframes are marked on it, except while the rail beside it shows them */
  marked: boolean;
  onCopy: () => void;
}) {
  const e = props.editor;
  const marks = () =>
    props.marked
      ? e.held().map(i => {
          const k = e.shownKeyframes()[i];
          return { t: e.K() > 1 ? i / (e.K() - 1) : 0.5, paint: k?.paint ?? k?.hex ?? "" };
        })
      : [];
  return (
    <div class={styles.bar}>
      {/* the strip guards its own paint against flashing, as the picture does */}
      <StopStrip
        stops={e.shownStops()}
        marks={marks()}
        reading={e.reading()}
        short={props.narrow}
        onCopy={props.onCopy}
      />
    </div>
  );
}

/** The side: the keyframes, the three axes and the actions, then the hex of a keyframe held alone. */
function Side(props: Omit<PageProps, "narrow"> & { narrow: boolean }) {
  const e = props.editor;
  let side!: HTMLElement;
  let rows: HTMLDivElement | undefined;
  let acts: HTMLDivElement | undefined;
  const hex = () => e.shownKeyframes()[e.lead()]?.hex ?? "#000000";
  /* the stop a plot or the color solid is being read at, as the strip lifts it, said again at the hex line's end; the
     last one read stays while its line fades */
  const read = createMemo(() => {
    const at = e.reading();
    const list = e.shownStops();
    return at === null || !list.length ? null : list[stopNear(list.length, at)];
  });
  const lastRead = createMemo<ReturnType<typeof read>>(prev => read() ?? prev ?? null);
  /* The plots share what the window leaves the side under its other rows, read from the rows themselves, so a plot's
     own height takes no part in it. In a window too low for the plots at their least the side scrolls its rows. */
  const [plotH, setPlotH] = createSignal(160);
  onSettled(() => {
    let frame = 0;
    const size = () => {
      frame = 0;
      if (props.narrow || !rows || !acts) return;
      const others = rows.offsetHeight + acts.offsetHeight - 3 * untrack(plotH);
      setPlotH(
        Math.max(PLOT_LEAST, Math.min(PLOT_MOST, Math.floor((side.clientHeight - others) / 3)))
      );
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(size);
    };
    const sizes = new ResizeObserver(soon);
    sizes.observe(side);
    if (rows) sizes.observe(rows);
    if (acts) sizes.observe(acts);
    soon();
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
  /* Where the rows follow the strip they stand under the first screen, and each axis comes in a task of its own, so a
     phone answers between them; beside the page they come at once, as the reader sees them. */
  const [axes, setAxes] = createSignal(untrack(() => props.narrow) ? 0 : 3);
  onSettled(() => {
    if (untrack(axes) === 3) return;
    let shown = 0;
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      setAxes(++shown);
      if (shown < 3) timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, 0);
    return () => clearTimeout(timer);
  });
  return (
    <aside
      ref={side}
      class={styles.side}
      data-narrow={props.narrow ? "" : undefined}
      aria-label={t("Editor")}
      onFocusIn={lift}
      onFocusOut={lower}
    >
      <div ref={rows} class={styles.rows}>
        <div class={styles.section}>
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
        </div>
        <For each={(["l", "c", "h"] as const).slice(0, axes())}>
          {axis => (
            <div class={styles.section} data-ruled="">
              <AxisRow editor={e} axis={axis} height={height()} />
            </div>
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
              value={hex()}
              onCommit={value => e.setHex(value)}
              onPick={value => void e.setHex(value, false)}
              beside={() => (props.narrow ? undefined : side)}
            />
          </Show>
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
                  <span
                    class={styles.readSwatch}
                    style={{ background: stop().paint ?? stop().hex }}
                  />
                  <span>{stop().hex}</span>
                </>
              )}
            </Show>
          </span>
        </div>
      </div>
    </aside>
  );
}

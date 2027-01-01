import { hexToSrgb, luminance } from "@grabient/engine/color.ts";
import { gradientCss } from "@grabient/engine/css.ts";
import { isFixedSize, resolveSize, type Size } from "@grabient/engine/view.ts";
import { msg, t } from "@grabient/i18n";
import { announce } from "@grabient/ui/announce.ts";
import { BackToTop } from "@grabient/ui/BackToTop.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { keepKeyboard } from "@grabient/ui/dismiss.ts";
import { type Format, FormatStrip, SWATCH_CHIPS } from "@grabient/ui/FormatStrip.tsx";
import { createFlashGuard } from "@grabient/ui/flash.ts";
import { Icon } from "@grabient/ui/Icon.tsx";
import { keyRow } from "@grabient/ui/keymap.ts";
import { matches, rowKeys, typing } from "@grabient/ui/keys.ts";
import { Like } from "@grabient/ui/Like.tsx";
import { createLive, printing } from "@grabient/ui/live.ts";
import { reducesNow } from "@grabient/ui/motion.ts";
import { bandOf, PaletteSheet } from "@grabient/ui/PaletteSheet.tsx";
import { phrased } from "@grabient/ui/phrases.tsx";
import { SizeControl } from "@grabient/ui/SizeControl.tsx";
import { PageStrip } from "@grabient/ui/StopStrip.tsx";
import { size, space } from "@grabient/ui/tokens.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import { isServer } from "@solidjs/web";
import { useLocation, useRouter } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import {
  createEffect,
  createMemo,
  createSignal,
  type Element,
  Loading,
  lazy,
  NoHydration,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext
} from "solid-js";
import { signInUnavailable, unreachable } from "../../app/connection.ts";
import { engaged } from "../../app/engaged.ts";
import { loadAgain, rewriteQuietly } from "../../app/navigation.ts";
import { ShellContext } from "../../app/shell.ts";
import { toast } from "../../app/toast.ts";
import { type PaletteView, relTo } from "../../lib/page-meta.ts";
import { shownError } from "../../lib/query.ts";
import {
  countDue,
  likeCount,
  liked,
  noteCounts,
  readLikeCounts,
  toggleLike
} from "../account/likes.ts";
import { account } from "../account/session.ts";
import { similarHref } from "../gallery/similar.ts";
import { recallView, rememberedView } from "../list/appearance.ts";
import { useInEditor } from "../palette-use/use.ts";
import { createSelectionScreen } from "../selection/SelectionScreen.tsx";
import {
  loadSelection,
  roomNote,
  selected,
  selection,
  toggle as toggleSelected
} from "../selection/selection.ts";
import { endBoot, FIT_SCRIPT } from "./boot.ts";
import type { Panel } from "./Corner.tsx";
import styles from "./Editor.module.css";
import { holdCorner } from "./EditorCorner.tsx";
import { createPaletteEditor, type PaletteEditor } from "./editor.ts";
import { FilePicture } from "./FilePicture.tsx";
import { followAddress, pageAt } from "./history.ts";
import { editorBindings, keyOf } from "./keys.ts";
import { brought, codeLost, codeNear } from "./late.ts";
import { paletteName } from "./name.ts";
import {
  factsOf,
  keepFacts,
  NARROW,
  type PaletteData,
  type Part,
  paletteTitle,
  SheetPart,
  SidePart
} from "./page.ts";
import { createFormats } from "./pressed.ts";
import { createRest, type Rest } from "./rest.ts";
import { createReturn } from "./return.ts";
import { StaticPart } from "./StaticPalette.tsx";
import { createPaletteSave, type PaletteSave } from "./save.ts";
import { NO_IMAGE_CLIPBOARD, STRIP_COPY, STRIP_FILES, type Taken } from "./taken.ts";
import { createNear, trail } from "./trail.ts";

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
/* the page a crawler reads, which the server alone draws: the browser's build of the editor carries none of it */
const staticPart = createIsomorphicFn()
  .server((data: PaletteData): Element => <StaticPart data={data} />)
  .client((_data: PaletteData): Element => null);
/* The account's collections come with the first palette selected: no page needs them before. */
const AddToCollection = lazy(() =>
  brought(() => import("./Collect.tsx").then(m => ({ default: m.AddToCollection })))
);
const SaveSelection = lazy(() =>
  brought(() => import("./Collect.tsx").then(m => ({ default: m.SaveSelection })))
);
/* how long a page has been live when the sheet's code is asked for, where nothing asked sooner */
const SHEET_CODE_MS = 3000;
/* how soon after a press that turned the palette its new name is the press's to say: a page's undo lands later */
const TURN_SAID_MS = 1500;
/** Whether the window answers a media query, followed while the calling component is mounted: no until the page is
    live, since the server that drew it knows no window. */
function createMedia(query: string, live: () => boolean) {
  const media = isServer ? null : matchMedia(query);
  const [matches, setMatches] = createSignal(!!media?.matches);
  const follow = (event: MediaQueryListEvent) => setMatches(event.matches);
  media?.addEventListener("change", follow);
  onCleanup(() => media?.removeEventListener("change", follow));
  return () => live() && matches();
}

/** A part of the page whose code comes after the first screen's: there at once where the browser has its code and a
    reader is to see it whole (`now`), else in its turn once `wanted` says so, ahead of the parts out of the window where
    its reader waits for it (`awaited`), and at once for a printer. Its place stays empty while its code does not come
    (late.ts), and code that is not here is not asked for while the connection is known to be gone. */
function createPart<T>(
  part: Part<T>,
  wanted: () => boolean,
  now: () => boolean,
  awaited: () => boolean = () => false
): () => T | null {
  const [code, setCode] = createSignal<{ made: T } | null>(
    untrack(() => {
      const made = now() ? part.now() : undefined;
      return made ? { made } : null;
    })
  );
  createEffect(
    () => wanted() && !code() && (codeNear() || !!part.now()),
    asked => {
      if (!asked) return;
      let left = false;
      let off = () => {};
      const here = part.now();
      void (here ? Promise.resolve(here) : brought(part.load)).then(made => {
        if (!left) off = inTurn(() => setCode({ made }), untrack(awaited));
      });
      return () => {
        left = true;
        off();
      };
    }
  );
  createEffect(printing, on => {
    const made = on && !untrack(code) ? part.now() : undefined;
    if (made) setCode({ made });
  });
  return () => code()?.made ?? null;
}

/** The side's panel: shown or put away, kept in this browser. A window 900px wide or less has no side to put away. */
function createPanel(narrow: () => boolean, live: () => boolean): Panel {
  const KEY = "grabient-panel";
  const stored = () => {
    try {
      return localStorage.getItem(KEY) !== "0";
    } catch {
      return true;
    }
  };
  const [pref, setPref] = createSignal(isServer || stored());
  const open = () => !live() || pref() || narrow();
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

/** The editor over the palette the route names. The server draws its first screen (the picture, the strip, the name,
    their presses) and the browser takes that up where it stands: nothing of it is drawn again. What only the browser
    knows (`live`) and every other part come after, each in its place. `first` is what the page opened with, which the
    route reads as the document is taken up, before this code is in, and the location is the router's as it stands: a
    component that starts on a signal written since the server drew its page is made anew once that page is taken up,
    and every press made on it meanwhile goes with it. */
export default function Editor(props: { data: PaletteData; first: PaletteData }) {
  const live = createLive();
  /* the browser draws a page it opens itself whole, from its first frame: nothing of it was sent */
  const sent = !untrack(live);
  const router = useRouter();
  const location = useLocation();
  const shell = useContext(ShellContext)!;
  const first = props.first;
  keepFacts(first);
  /* what Random keeps and the selection are the address's alone: the route's data never carries them */
  const entry = () => router.latestLocation.state as { edits?: unknown; opened?: unknown };
  const at = pageAt(router.latestLocation) ?? first.page;
  const e = createPaletteEditor(at, sent ? undefined : entry());
  /* what the entry and the tab keep of the page, which the server never saw: its undo, the view it opened with. Before
     the presses made while the page started, which are done over it. */
  onSettled(() => {
    if (!sent) return;
    recallView();
    e.arrive(at, entry());
  });
  const rest = createRest();
  rest.opened(first.page.seed);
  /* the styles' own answers, so the parts drawn and the rules that lay them out never disagree */
  const narrow = createMedia(`(max-width: ${NARROW}px)`, live);
  const panel = createPanel(narrow, live);
  holdCorner({ editor: e, panel });
  const back = createReturn();
  const address = followAddress(e, router, location, page => {
    rest.opened(page.seed);
    back.landed();
  });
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
  /* Code this document gets no more (late.ts): the page loads again for it at its own address, which holds every edit,
     once the reader's hand is off it. An entry of the history does so once: what is missing there too stays away. */
  createEffect(
    () => codeLost() && !e.pressing(),
    now => {
      if (!now || (history.state as { again?: boolean } | null)?.again) return;
      const timer = setInterval(() => {
        if (typing(document.activeElement)) return;
        clearInterval(timer);
        address.settle();
        rewriteQuietly(window.location.href, { ...history.state, again: true });
        loadAgain();
      }, 250);
      return () => clearInterval(timer);
    }
  );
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
  /* the first screen is live: the page it stood in for goes, and the mark with it */
  createEffect(live, on => {
    if (!on) return;
    const copied = endBoot();
    if (!copied) return;
    for (let i = 0; i < copied; i++) used("copy", "hex");
    announce(t("Copied"));
  });

  /* the palette as a copy or a download takes it */
  const taken = (stage: Size): Taken => ({
    seed: e.seed(),
    style: e.style(),
    steps: e.steps(),
    angle: e.angle(),
    size: e.size(),
    pixels: resolveSize(e.size(), stage),
    stops: e.stopsTaken()
  });
  const used = (action: "copy" | "download", format: string) =>
    useInEditor(action, format, e.openedSeed(), drawn());
  /* the heart: the count for everyone, the press for an account, saved in the view on screen; signed out it leads to
     sign in, and a refusal says why. The page's own palette shows the count the server read with it from its first
     frame, before the page notes it */
  const heart: Heart = {
    liked: () => liked(e.seed()),
    count: () => likeCount(e.seed(), e.seed() === first.page.seed ? (first.facts?.likes ?? 0) : 0),
    toggle() {
      const { seed, ...view } = drawn();
      // the way to sign in leads back to the address, which an edit made a moment ago may still wait to be in
      if (!account()) address.settle();
      toggleLike(seed, !liked(seed), { view }).catch((reason: unknown) =>
        toast(shownError(reason, msg("Couldn't save the palette.")))
      );
    }
  };
  /* what the page says of the palette, its name first, follows the frame that shows it */
  const told = trail(e, back.returning, () => true);
  const facts = () =>
    factsOf(told.seed()) ?? (told.seed() === props.data.page.seed ? props.data.facts : null);
  /* the server's heading is the page's while its palette, style and steps are: a written title names the palette
     drawn as it was saved, which a turn of its angle leaves standing */
  const own = () =>
    told.seed() === first.page.seed &&
    told.style() === first.page.view.style &&
    told.steps() === first.page.view.steps;
  const heading = () => (own() ? first.heading : undefined);
  /* the name the page shows for the palette, read once a change by the sheet's name row, the picture's caption and the
     press to palettes like it */
  const name = createMemo(() => paletteName(told, heading(), facts()));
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
  /* a press that turned the palette into another at once tells a screen reader, once, the name the page shows for it
     now; a drag's palettes are named only as they are drawn */
  let said = 0;
  createEffect(
    () => [told.seed(), name()] as const,
    ([, called]) => {
      const at = e.turnedAt();
      if (at === said || performance.now() - at >= TURN_SAID_MS) return;
      said = at;
      announce(called);
    }
  );
  return (
    <>
      <Page
        data={first}
        live={live}
        sent={sent}
        editor={e}
        panel={panel}
        narrow={narrow}
        save={save}
        back={back}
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
  data: PaletteData;
  /** what only the browser knows may be drawn */
  live: () => boolean;
  /** the server drew this page: its first screen stands, and the rest comes after it */
  sent: boolean;
  editor: PaletteEditor;
  panel: Panel;
  /** the window has no room for a side: the controls follow the strip */
  narrow: () => boolean;
  save: PaletteSave;
  /** the page's way back to where its reader left it */
  back: ReturnType<typeof createReturn>;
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
  let sheet!: HTMLElement;
  let stage: HTMLElement | undefined;
  let rail: HTMLElement | undefined;
  const [band, setBand] = createSignal<number | null>(null);
  /* the stage's own pixels: Auto's size, and what an auto side follows */
  const [stageSize, setStageSize] = createSignal<Size>({ width: 800, height: 400 });
  props.chosen.sized(stageSize);
  const narrow = props.narrow;
  /* a window too low for the sheet's name under the first screen: the styles put its row away, and the height the
     sheet reports for it must not bring it back */
  const low = createMedia(`(max-height: ${LOW}px)`, props.live);
  /* the side stands beside the page, or its rows follow the strip. Until the page is live its styles choose, so every
     place one may stand in is there (Editor.module.css, `.boot`) */
  const sided = () => props.panel.open() || narrow();
  const railed = () => !props.panel.open() && !narrow();
  const unsure = () => !props.live();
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
    const sizes = new ResizeObserver(() => {
      grown();
      soon();
    });
    sizes.observe(page);
    addEventListener("scroll", soon, { passive: true });
    return () => {
      sizes.disconnect();
      removeEventListener("scroll", soon);
      cancelAnimationFrame(frame);
    };
  });
  const go = (top: number) => scrollTo({ top, behavior: reducesNow() ? "auto" : "smooth" });
  /* What stands under the first screen comes once its reader is near it. It is there from the first frame beside the
     side of a page the browser opens itself, and wherever a reader comes back to it. */
  const { returning, grown } = props.back;
  const cameBack = untrack(returning);
  const whole = cameBack || untrack(() => !props.sent && !narrow());
  /* and the picture over it has the height its name's row leaves it, which it hears a frame later otherwise */
  createEffect(
    () => returning() && !narrow() && props.name(),
    named => {
      if (named) setBand(bandOf(sheet));
    }
  );
  const [near, setNear] = createSignal(false);
  onSettled(() => {
    const seen = new IntersectionObserver(
      entries => {
        if (!entries[entries.length - 1].isIntersecting) return;
        setNear(true);
        seen.disconnect();
      },
      { rootMargin: "50% 0px" }
    );
    seen.observe(sheet);
    return () => seen.disconnect();
  });
  const part = createPart(
    SheetPart,
    () => props.live() && (near() || returning()),
    () => whole,
    returning
  );
  /* its code is asked for once the first presses are likely past, wherever the reader is: one who comes to it with no
     connection, or after another build has taken this one's place, finds it all the same */
  createEffect(
    () => props.live() && codeNear(),
    on => {
      if (!on) return;
      let off = () => {};
      const timer = setTimeout(() => {
        off = inTurn(() => void SheetPart.load().catch(() => {}));
      }, SHEET_CODE_MS);
      return () => {
        clearTimeout(timer);
        off();
      };
    }
  );
  const sheetNear = createNear(() => sheet);
  const parts = createMemo(() => {
    const made = part();
    return made
      ? untrack(() =>
          made.createSheet({
            editor: trail(e, returning, sheetNear),
            sheet: () => sheet,
            whole: whole || printing(),
            returning,
            rest: props.rest,
            facts: props.facts,
            frames: props.frames,
            name: props.name,
            opened: props.opened,
            taken: () => props.taken(stageSize()),
            used: props.used,
            clear: docked,
            /* a page come back to has a reader, who may not have moved on it yet */
            engaged: () => engaged() || cameBack,
            selection: props.chosen.press
          })
        )
      : null;
  });
  const stageEditor = trail(e, () => !docked());
  /* What stood in for the page while it started is nobody's: no part drew it here, so it is taken out by hand, with the
     room its script measured, which the page now says of itself. The links of the static page stay, out of sight, until
     the sheet has its own: they lead on for what reads the page as its scripts left it and never comes near the sheet.
     They are held from before the page is taken up, since a build's page lets go of all that is not its own by then. */
  let links: globalThis.Element[] = [];
  let spare: HTMLElement | undefined;
  createEffect(
    () => [props.live(), !!parts()] as const,
    ([on, whole]) => {
      if (!on) return;
      page.style.removeProperty("--dock-h");
      for (const old of page.querySelectorAll(":scope > script, :scope > .palette-static"))
        old.remove();
      if (whole) {
        spare?.remove();
        links = [];
      } else if (links.length && !spare) {
        spare = document.createElement("div");
        spare.hidden = true;
        spare.append(...links);
        page.append(spare);
      }
    }
  );
  return (
    <main
      ref={el => {
        page = el;
        links = [...el.querySelectorAll(":scope > .palette-static > [data-links]")];
      }}
      id="main"
      class={[styles.page, { [styles.boot]: unsure() }]}
      hidden={props.chosen.open()}
      data-alone={sided() ? undefined : ""}
      data-railed={railed() ? "" : undefined}
      data-beside-scrollbar=""
      style={
        band() !== null && !narrow() && !low() && !printing()
          ? { "--peek": `${band()}px` }
          : undefined
      }
    >
      {/* the page a crawler reads, and a reader whose scripts never come: gone with the boot */}
      <Show when={unsure()}>
        <NoHydration>{staticPart(props.data)}</NoHydration>
      </Show>
      {/* the parts stand in the order they are read and the keyboard walks them: beside the page the side comes first;
          where its rows follow the strip, after the strip */}
      <Show when={sided() && !narrow()}>
        <Aside {...props} narrow={false} />
      </Show>
      <div class={styles.scrolled}>
        <Stage
          {...props}
          editor={stageEditor}
          moved={moved()}
          raised={raised()}
          docked={docked()}
          stage={stageSize()}
          onStage={setStageSize}
          ref={el => {
            stage = el;
          }}
        />
        <Show when={unsure() || railed()}>
          <RailDock
            {...props}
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
        <Show when={unsure() || narrow() || printing()}>
          <Aside {...props} narrow />
        </Show>
        <PaletteSheet
          ref={el => {
            sheet = el;
          }}
          title={phrased(parts()?.title() ?? props.name())}
          titleAs={unsure() ? "div" : undefined}
          onBand={height => setBand(height)}
          resting={!raised()}
          actions={<Tools editor={e} heart={props.heart} paper />}
          line={parts()?.line()}
          words={parts()?.words()}
          figures={parts()?.figures()}
        >
          {parts()?.list()}
        </PaletteSheet>
      </div>
      <BackToTop
        shown={!narrow() || docked()}
        resting={!docked()}
        down={!nearer()}
        raised={selection().length > 0 && moved()}
        onDown={() => go(reach())}
        onUp={() => go(0)}
      />
      {/* a phone's sheet has the way into the selection at the page's corner, as a list has, once the page has moved:
          at rest the picture's own presses hold it */}
      <span class={styles.floats} data-away={moved() ? undefined : ""} inert={!moved()}>
        {props.chosen.float()}
      </span>
      <Show when={unsure()}>
        <NoHydration>
          <script innerHTML={import.meta.env.SSR ? FIT_SCRIPT : ""} />
        </NoHydration>
      </Show>
    </main>
  );
}

/** The side's place: beside the page, or after the strip where a window has no room for a side. Its rows come into it
    with their own code, and it is named once it holds them. */
function Aside(props: Omit<PageProps, "narrow"> & { narrow: boolean }) {
  let side!: HTMLElement;
  const part = createPart(
    SidePart,
    props.live,
    () => props.live() && (!props.narrow || printing())
  );
  const label = () => (part() ? t("Editor") : undefined);
  return (
    <aside
      ref={side}
      class={styles.side}
      data-narrow={props.narrow ? "" : undefined}
      aria-label={label()}
    >
      <Show when={part()}>
        {made => {
          const { Side } = untrack(made);
          return <Side editor={props.editor} save={props.save} narrow={props.narrow} side={side} />;
        }}
      </Show>
    </aside>
  );
}

/** The keyframe rail's place between the picture and the strip, while the side is away: its line until its handles
    come. */
function RailDock(props: PageProps & { out: boolean; ref: (el: HTMLElement) => void }) {
  const part = createPart(SidePart, props.live, props.live);
  return (
    <div
      ref={props.ref}
      class={styles.railDock}
      data-out={props.out ? "" : undefined}
      inert={props.out}
    >
      <Show
        when={part()}
        fallback={
          <div class={styles.rail}>
            <i class={styles.railLine} />
          </div>
        }
      >
        {made => {
          const { Rail } = untrack(made);
          return <Rail editor={props.editor} panel={props.panel} />;
        }}
      </Show>
    </div>
  );
}

/** The palette's own presses: the heart, the way into the selection once it holds something, and the check that puts
    the palette in it, with Add to collection under the check once it is in. Over the picture they are glass, and on a
    touch screen the heart and the plus wait for a tap on it, while the check that says the palette is in the selection
    stays, as a card keeps its own; the way into the selection stands at the picture's foot there (Stage). In the
    sheet's head they are the page's own, without the way into the selection, which its list's row has. */
function Tools(props: {
  editor: PaletteEditor;
  heart: Heart;
  paper?: boolean;
  chosen?: PageProps["chosen"];
}) {
  const e = props.editor;
  const drawn = () => ({ seed: e.seed(), style: e.style(), steps: e.steps(), angle: e.angle() });
  const chosen = () => selected(drawn());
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
      <span class={styles.beside}>{props.chosen?.press()}</span>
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
            if (toggleSelected(drawn()) === "made room") toast(roomNote(1));
          }}
        >
          <Icon name={chosen() ? "check" : "plus"} size={15} />
        </Button>
        <Show when={chosen()}>
          <Loading>
            <AddToCollection palette={drawn} size="lg" />
          </Loading>
        </Show>
      </span>
    </>
  );
}

/* a picture's lights, for the flash guard: each color's relative luminance, in the order it draws them */
const lights = (paints: readonly { hex: string }[]) =>
  paints.map(p => luminance(hexToSrgb(p.hex) ?? [0, 0, 0]));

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
  /* in the screen's own colors by the styles, as the server drew it */
  const art = () => {
    const paint = (stops: string[]) => gradientCss(stops, e.shownStyle(), e.angle());
    return { "--art": paint(calm().map(s => s.hex)), "--art-p3": paint(calm().map(s => s.p3)) };
  };
  /* the size a row of the size list is resting on, painted without being set; the stage's cleanup lets it go */
  const [sizePeek, setSizePeek] = createSignal<Size | null | undefined>(undefined, {
    ownedWrite: true
  });
  const drawn = () => {
    const peek = sizePeek();
    if (peek !== undefined) return peek;
    return e.size() ? resolveSize(e.size(), props.stage) : null;
  };
  /* a size with an auto side is the stage's own shape, which the server cannot know: its stage stands empty until the
     page has measured it */
  const [measured, setMeasured] = createSignal(untrack(() => !props.sent));
  const unmeasured = () => {
    const size = e.size();
    return !measured() && !!size && !isFixedSize(size);
  };
  onSettled(() => {
    /* a tap made while the page started has shown them already (boot.ts) */
    if (el.hasAttribute("data-shown")) setShown(true);
    const away = (event: PointerEvent) => {
      if (shown() && !el.contains(event.target as Node)) setShown(false);
    };
    document.addEventListener("pointerdown", away, true);
    const sizes = new ResizeObserver(() => {
      if (!el.clientWidth) return;
      props.onStage({ width: Math.round(el.clientWidth), height: Math.round(el.clientHeight) });
      setMeasured(true);
    });
    sizes.observe(el);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      sizes.disconnect();
      setSizePeek(undefined);
    };
  });
  const formats = createFormats(props.live);
  const copy = async (f: Format) => {
    try {
      const take = props.taken(props.stage);
      await formats(made => made.copyFormat(f, take));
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
      const take = props.taken(props.stage);
      await formats(made => made.copyLink(f, take));
      props.used("copy", `link:${f}`);
      return true;
    } catch {
      toast(t("Couldn't copy the palette."));
      return false;
    }
  };
  const download = (f: Format) => {
    const take = props.taken(props.stage);
    return formats(made => made.saveFormat(f, take)).then(
      () => props.used("download", f),
      () => toast(t("Couldn't download the file."))
    );
  };
  const similar = () => similarHref(e.seed(), rememberedView());
  return (
    /* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a tap on the artwork shows its presses to a finger; a mouse and the keyboard have them anyway */
    <div
      ref={div => {
        el = div;
        props.ref(div);
      }}
      class={styles.stage}
      data-picture-stage=""
      data-shown={shown() ? "" : undefined}
      data-out={props.docked ? "" : undefined}
      inert={props.docked}
      onPointerDown={event => {
        finger = event.pointerType === "touch";
      }}
      onClick={event => {
        if ((event.target as HTMLElement).closest("a, button, input, [role='dialog']")) return;
        /* a tap made before the page was live is told again by its click alone, which says a finger's where it can */
        if (finger || ("pointerType" in event && event.pointerType === "touch")) setShown(!shown());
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
            <div class={styles.paint} role="img" aria-label={t("The gradient")} style={art()} />
          </>
        }
      >
        {size => (
          <Show when={!unmeasured()}>
            <div
              class={styles.fitted}
              role="img"
              aria-label={t("The gradient")}
              style={{
                "--ar": String(size().width / size().height),
                "--w": `${size().width}px`,
                ...art()
              }}
            />
          </Show>
        )}
      </Show>
      {/* The picture's foot while its presses wait: the name, on a phone, where the sheet's name row is under the first
          screen, and on any touch screen the way into the selection, in the corner it floats over once the page has
          moved. A tap's presses come to the same foot, and it goes up a row for them. */}
      <div class={styles.resting}>
        <p class={styles.caption} dir="auto" aria-hidden="true">
          <span class={styles.captionLines}>{props.name()}</span>
        </p>
        <span class={styles.way} data-away={props.moved ? "" : undefined}>
          {props.chosen.press()}
        </span>
      </div>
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
      {/* and the presses there: the copies at its end and the size at its start, over them where a phone has no room beside */}
      <div class={styles.foot}>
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
              copy={STRIP_COPY}
              download={STRIP_FILES}
              swatches={SWATCH_CHIPS}
              link={STRIP_FILES}
              onCopy={copy}
              onDownload={f => void download(f)}
              onLink={link}
            />
          </span>
        </div>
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
      <PageStrip
        stops={e.shownStops()}
        marks={marks()}
        reading={e.reading()}
        short={props.narrow}
        onCopy={props.onCopy}
      />
    </div>
  );
}

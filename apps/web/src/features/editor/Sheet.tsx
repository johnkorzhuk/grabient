import { decodePalette } from "@grabient/engine";
import { sampleStops } from "@grabient/engine/curve.ts";
import { effectBare } from "@grabient/engine/effect.ts";
import { seedName } from "@grabient/engine/name.ts";
import { DEFAULT_SIZE, effectSoftShare } from "@grabient/engine/view.ts";
import { locale, localHref, msg, t } from "@grabient/i18n";
import { CollectionGroup, CollectionGroupPlaceholder } from "@grabient/ui/CollectionGroup.tsx";
import { type Format, FormatStrip, SWATCH_CHIPS } from "@grabient/ui/FormatStrip.tsx";
import { printing } from "@grabient/ui/live.ts";
import { PaletteCard } from "@grabient/ui/PaletteCard.tsx";
import { PaletteCardPlaceholder } from "@grabient/ui/PalettePlaceholder.tsx";
import { SheetFigures, SheetLine, SheetList, SheetWords } from "@grabient/ui/PaletteSheetParts.tsx";
import { Segmented } from "@grabient/ui/Segmented.tsx";
import { SolidPane } from "@grabient/ui/SolidPane.tsx";
import { inTurn } from "@grabient/ui/turns.ts";
import { useQueryClient } from "@tanstack/solid-query";
import { useRouter } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  createSignal,
  type Element,
  flush,
  Loading,
  lazy,
  onSettled,
  Show,
  untrack
} from "solid-js";
import { signInUnavailable, unreachable } from "../../app/connection.ts";
import { SiteFooter } from "../../app/Frames.tsx";
import { inPlace } from "../../app/navigation.ts";
import { toast } from "../../app/toast.ts";
import { DEFAULT_FRAME, framePath, nextFrame, type RisingFrame } from "../../lib/orders.ts";
import { examplesPath, heading, relTo } from "../../lib/page-meta.ts";
import type { Drawn } from "../../lib/palette.ts";
import { cardPicture } from "../../lib/picture.ts";
import { shownError } from "../../lib/query.ts";
import { likeCount, liked, noteCounts, readLikeCounts, toggleLike } from "../account/likes.ts";
import { account } from "../account/session.ts";
import { accountView } from "../account/state.ts";
import { collectionHref } from "../collections/address.ts";
import { ExamplesLink } from "../examples/ExamplesLink.tsx";
import { askCredit, creditName, creditOf, creditWords } from "../gallery/credit.ts";
import { relativeAge } from "../gallery/drawing.ts";
import { readerOrder, recallOrder, rememberOrder } from "../gallery/order.ts";
import { framesQuery } from "../gallery/queries.ts";
import { similarHref } from "../gallery/similar.ts";
import { sortSearch } from "../gallery/sort.ts";
import { cardWords } from "../gallery/words.ts";
import {
  drawnIn,
  type ListView,
  listEffect,
  rememberedView,
  viewParams
} from "../list/appearance.ts";
import { ListAd } from "../list/ListAd.tsx";
import { useOpened, useTaken } from "../palette-use/use.ts";
import { roomNote, selected, toggle } from "../selection/selection.ts";
import { openedFrom, seedAddress } from "./address.ts";
import { codeSources } from "./code.ts";
import type { PaletteEditor } from "./editor.ts";
import { effectLabel } from "./effect-page.ts";
import { copyContrast, copyLink, copyOrSave, saveContrast, saveFormat } from "./formats.ts";
import { brought } from "./late.ts";
import { savedLook } from "./look.ts";
import { askFacts, type PaletteData } from "./page.ts";
import type { Rest } from "./rest.ts";
import { type Similar, similarQuery } from "./similar.ts";
import {
  effectCopyFormats,
  effectLinkFormats,
  NO_IMAGE_CLIPBOARD,
  STRIP_COPY,
  STRIP_FILES,
  type Taken
} from "./taken.ts";

/* The editor's sheet past its name's row, which the page draws with its first screen (Editor.tsx): the collections that
   hold the palette, which of its colors read on which and on the reader's own text colors, its path through the color
   solid, the palette as text, the way to its examples, and the palettes like it. All but the last are read from the
   palette, in the browser, and the reader's own collections from the account's copy. The palettes like it, and the
   public collections the answer names, are asked for only while the sheet has a good part of the window and the palette
   has rested: a palette opened and edited on the first screen asks the server nothing however many edits it takes. */

/* Rising's frames as its press says them: short after its name, in full to a reader who listens. The lists' row says
   the same (the design system's ListNav), which is a component and would bring its styles with it. */
const FRAMES: Readonly<Record<RisingFrame, { short: string; name: string }>> = {
  "1w": { short: msg("1w", "frame"), name: msg("Rising, 1 week") },
  "3m": { short: msg("3m", "frame"), name: msg("Rising, 3 months") },
  "1y": { short: msg("1y", "frame"), name: msg("Rising, 1 year") }
};
/* how many cards the palettes like this one take: the ad's first, then the palettes' */
const SHOWN = 12;
/* the palettes' places while an answer is on its way to a page as tall as its reader left it */
const PLACES: readonly null[] = Array.from({ length: SHOWN - 1 }, () => null);
/* how long another palette or view stands before the page says how it is drawn */
const DESCRIBE_MS = 250;
/* how long a turn spends on their cards: one at least, more where the device draws them faster */
const CARDS_MS = 6;
/* the sheet has the window's lower two fifths: the reader has left the first screen for it */
const LOWER = 0.4;
const CONTRAST: Format[] = ["svg", "png"];
const INKS_KEY = "grabient-contrast-inks";
const INKS_MAX = 12;
/* where a palette taken from one of these cards was taken, for the counts */
const PLACE = { surface: "editor" } as const;

type Item = Similar["items"][number];
type Holding = typeof import("./Collect.tsx").ownHolding;
type OwnWords = typeof import("./Collect.tsx").ownWords;
/* a signed-out reader who selects nothing loads none of the account's collections */
const AddToCollection = lazy(() =>
  brought(() => import("./Collect.tsx").then(m => ({ default: m.AddToCollection })))
);
/* the effects' pictures load with the sheet's first need of them, never with the page */
const EffectArt = lazy(() =>
  brought(() => import("./EffectArt.tsx").then(m => ({ default: m.EffectArt })))
);

/** The reader's own text colors for the contrast grid, kept in this browser, written once they rest. */
function createInks() {
  const [inks, setInks] = createSignal<string[]>([]);
  onSettled(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(INKS_KEY) ?? "[]");
      if (Array.isArray(raw))
        setInks(
          [
            ...new Set(
              raw.filter((h): h is string => typeof h === "string" && /^#[0-9a-f]{6}$/.test(h))
            )
          ].slice(0, INKS_MAX)
        );
    } catch {
      /* none kept */
    }
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = (next: string[]) => {
    setInks(next);
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        if (next.length) localStorage.setItem(INKS_KEY, JSON.stringify(next));
        else localStorage.removeItem(INKS_KEY);
      } catch {
        /* a browser that keeps no site data: they last as long as the page */
      }
    }, 300);
  };
  return [inks, write] as const;
}

/** A copy that says why it could not be made, in the reader's words; true when it was. */
const copied = (work: Promise<void>): Promise<boolean> =>
  work.then(
    () => true,
    (reason: unknown) => {
      toast(
        reason instanceof Error && reason.message === NO_IMAGE_CLIPBOARD
          ? t("Images can't be copied here.")
          : t("Couldn't copy the palette.")
      );
      return false;
    }
  );

/** A card's name for a palette: what its colors are called in its view, else the word for one. */
const sheetName = (seed: string, view: { style: Parameters<typeof seedName>[1]; steps: number }) =>
  seedName(seed, view.style, view.steps, { t, locale: locale() }) || t("Palette");

/* the sheet's parts in the order they come, each in a turn of its own */
const PARTS = ["head", "code", "contrast", "solid", "list"] as const;
type SheetPart = (typeof PARTS)[number];

/** The sheet's parts for its frame's slots, and the name the reader's own words give the palette. */
export function createSheet(props: {
  editor: PaletteEditor;
  /** the frame they stand in, once it is in the page */
  sheet: () => HTMLElement;
  /** every part at once, not in turns */
  whole: boolean;
  /** the page is on its way back to where its reader left it (return.ts): nothing waits, so it is as tall at once */
  returning: () => boolean;
  rest: Rest;
  facts: () => PaletteData["facts"];
  /** Rising's frames as the server told this document, where it drew the page */
  frames: PaletteData["frames"];
  /** the palette's name as the page shows it (name.ts) */
  name: () => string;
  opened: () => string;
  /** the palette as a copy or a download takes it now */
  taken: () => Taken;
  /** the same as the sheet reads it, behind the press that changed it: what its code writes */
  written: () => Taken;
  used: (action: "copy" | "download", format: string) => void;
  /** the way into the selection, at the end of the row of palettes like this one */
  selection: () => Element;
  clear: () => boolean;
  /** a person has reached for the page (app/engaged.ts), before this code came or since */
  engaged: () => boolean;
}) {
  const e = props.editor;
  const { rest, engaged } = props;
  const queries = useQueryClient();
  const router = useRouter();
  const [inks, setInks] = createInks();
  const view = () => ({
    style: e.style(),
    steps: e.steps(),
    angle: e.angle(),
    soft: e.softIn(e.effects.kind()),
    grain: e.grain()
  });
  const [come, setCome] = createSignal(props.whole ? PARTS.length : 0);
  createEffect(
    () => [come(), props.returning() || printing()] as const,
    ([count, now]) => {
      if (count === PARTS.length) return;
      if (!now) return inTurn(() => setCome(count + 1));
      setCome(PARTS.length);
    }
  );
  const has = (part: SheetPart) => come() > PARTS.indexOf(part);
  /* a phone's sheet has no code (its styles' own width): none is made there */
  const small = matchMedia("(max-width: 800px)");
  const [coded, setCoded] = createSignal(!small.matches);
  onSettled(() => {
    const follow = () => setCoded(!small.matches);
    small.addEventListener("change", follow);
    return () => small.removeEventListener("change", follow);
  });

  /* the palettes like this one: the answer read last, or one the browser keeps, so a palette an undo or Back returns
     to shows its palettes at once */
  const [inView, setInView] = createSignal(false);
  onSettled(() => {
    const seen = new IntersectionObserver(
      entries => setInView(entries[entries.length - 1].isIntersecting),
      { rootMargin: `0px 0px -${LOWER * 100}% 0px` }
    );
    seen.observe(props.sheet());
    return () => seen.disconnect();
  });
  const [answered, setAnswered] = createSignal<{ seed: string; answer: Similar } | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  const answer = createMemo((): Similar | null => {
    const seed = e.seed();
    const got = answered();
    if (got?.seed === seed) return got.answer;
    return queries.getQueryData(similarQuery(seed, locale()).queryKey) ?? null;
  });
  /* asked once a person has reached for the page: a renderer's tall window has the sheet in view at once */
  createEffect(
    () => [inView() && engaged(), e.seed()] as const,
    ([inside, seed]) => {
      if (!inside) return;
      const options = similarQuery(seed, locale());
      /* a fresh answer the browser keeps is no ask: it neither waits nor lengthens the next wait */
      const kept = queries.getQueryState(options.queryKey);
      if (kept?.data && Date.now() - kept.dataUpdatedAt < 5 * 60_000) return;
      setFailed(null);
      rest.is(seed);
      const timer = setTimeout(() => {
        /* a palette opened from a card here lands on its first screen before the observer says the sheet left */
        if (props.sheet().getBoundingClientRect().top > innerHeight * (1 - LOWER)) return;
        rest.asked(seed);
        queries.fetchQuery(options).then(
          got => setAnswered({ seed, answer: got }),
          () => setFailed(seed)
        );
      }, rest.left());
      return () => {
        clearTimeout(timer);
        void queries.cancelQueries({ queryKey: options.queryKey });
      };
    }
  );

  /* The order is the reader's, the one the lists are in, kept for the tab (the lists' own record): the most liked
     first, or the rising in a frame; Saved is the account's own list and no order of these, so it reads Popular.
     Rising's frames are the ones an admin has left on: the document's own where the server drew this page, a list's
     where the reader came from one, and otherwise asked for once the sheet is in the window. Rising pressed while it
     is the order moves to the next of them. The answer holds every palette like this one, so an order sorts what the
     page holds and asks nothing. The tab's record is read once the sheet is live, as a list reads it. */
  onSettled(recallOrder);
  const sort = () => (readerOrder().order === "rising" ? "rising" : "popular");
  const told = untrack(() => props.frames);
  if (told && !queries.getQueryData(framesQuery().queryKey))
    queries.setQueryData(framesQuery().queryKey, [...told]);
  const [offered, setOffered] = createSignal<readonly RisingFrame[]>(
    queries.getQueryData(framesQuery().queryKey) ?? [DEFAULT_FRAME]
  );
  createEffect(inView, seen => {
    if (seen)
      void queries.fetchQuery(framesQuery()).then(setOffered, () => {
        /* the week's frame stands */
      });
  });
  const frame = () => {
    const kept = readerOrder().frame;
    return offered().includes(kept) ? kept : DEFAULT_FRAME;
  };
  const pickOrder = (next: string) => {
    if (next !== "rising") rememberOrder("popular");
    else if (sort() !== "rising") rememberOrder("rising");
    else rememberOrder("rising", nextFrame(frame(), offered()));
  };
  /* Rising's name and a frame's short one, as the lists' own row says them */
  const rising = () => t("Rising", { $context: "order" });
  const short = (f: RisingFrame) => t(FRAMES[f].short, { $context: "frame" });
  const like = createMemo(() => {
    const got = answer();
    return got
      ? sortSearch(
          got.items.filter(item => item.kseed !== e.seed()),
          sort(),
          frame()
        ).slice(0, SHOWN - 1)
      : null;
  });
  /* the counts beside the cards' hearts keep the age of the answer that brought them, and the old ones are asked for
     again only while the cards are in the window */
  createEffect(
    () => (inView() ? like() : null),
    items => {
      if (!items?.length) return;
      noteCounts(
        items.map(item => ({ seed: item.kseed, likes: item.likes })),
        untrack(answer)?.fetchedAt
      );
      void readLikeCounts(items.map(item => item.kseed)).catch(() => {});
    }
  );

  /* The collections that hold the palette: the reader's own first, private ones too, from the account's copy, which
     knows what each holds, so a pick in Add to collection shows here at once. Then the public ones, each once: the
     server's, where it sent the page for this palette, else the answer's. A collection's page needs the server, so
     with no connection its link stays in its place and leads nowhere; the account's own opens from the copy. */
  const [holding, setHolding] = createSignal<Holding | null>(null);
  const [wordsOf, setWordsOf] = createSignal<OwnWords | null>(null);
  createEffect(
    () => !!account(),
    signedIn => {
      if (signedIn)
        void import("./Collect.tsx").then(m => {
          setHolding(() => m.ownHolding);
          setWordsOf(() => m.ownWords);
        });
    }
  );
  /* the words the reader's own collection gives the palette, which the page is called by for its owner */
  const called = createMemo(() => {
    accountView();
    return wordsOf()?.(e.seed(), view()) ?? null;
  });
  const own = createMemo(() => {
    accountView();
    return holding()?.(e.seed()) ?? [];
  });
  const collections = () => {
    const mine = own();
    /* the server's, where it named any for the page it drew; else the answer's, which is read later. The server's
       says which are titled in the page's language, so indexed in it */
    const sent = props.facts()?.heldBy;
    const held: readonly {
      slug: string;
      title: string;
      english?: string;
      colors?: readonly string[];
    }[] = sent?.length ? sent : (answer()?.heldBy ?? []);
    return [...mine, ...held.filter(c => !mine.some(m => m.slug === c.slug))].map(c => {
      const href = collectionHref(c.slug);
      const said = sent?.length ? ("english" in c && c.english ? [locale()] : []) : undefined;
      return {
        title: c.title,
        href: unreachable(href) ? undefined : href,
        rel: relTo(localHref(href), said),
        colors: c.colors
      };
    });
  };
  /* What the reader set on this page (a style, steps or an angle) goes for every palette drawn here, as a list's
     choice goes for its cards; otherwise each is drawn as it was saved. The stage's size goes with every link. */
  const listed = (): ListView => {
    const set = e.opened().set;
    const effect = e.effects.effect();
    return {
      style: set.style ? e.style() : "auto",
      steps: set.steps ? e.steps() : "auto",
      angle: set.angle ? e.angle() : "auto",
      soft: e.softIn(effect?.kind ?? null),
      grain: e.grain(),
      size: e.size(),
      /* the list these lead to plays the effect too, each card in its own palette's shape behind the designed range */
      effect: listEffect(effect)
    };
  };
  const likeHref = () => {
    const query = new URLSearchParams({ q: e.seed() });
    for (const [name, value] of Object.entries(viewParams(listed())))
      if (value !== undefined) query.set(name, String(value));
    const list = sort() === "rising" ? framePath("/palettes/rising", frame()) : "/palettes";
    return `${list}?${query}`;
  };
  const title = () => called()?.title ?? props.name();
  /* Under a name of other words (a written title, the reader's own), what its colors call the palette in the reader's
     language, said again for another palette or view once it has stood a moment, so no frame of an edit spends on it.
     The sentence a search reads of it, its colors as hex and what the editor makes of them, is the page's description
     and its crawler's page (StaticPalette.tsx), never its reader's. */
  const said = () => {
    const effect = e.effect();
    const named = heading({
      kind: "palette",
      seed: e.seed(),
      palette: e.palette(),
      view: view(),
      ...(effect ? { effect } : {})
    });
    return named === title() ? undefined : named;
  };
  const [described, setDescribed] = createSignal(untrack(said));
  createEffect(
    () => [e.seed(), e.style(), e.steps(), e.angle(), e.effects.kind(), title()] as const,
    () => {
      if (untrack(props.returning)) {
        setDescribed(untrack(said));
        return;
      }
      const timer = setTimeout(() => setDescribed(untrack(said)), DESCRIBE_MS);
      return () => clearTimeout(timer);
    }
  );
  /* who brought the palette to Grabient, asked once it has stood a moment, so no frame of an edit asks, and once a
     person has reached for the page, so a crawler that renders it never reads the name */
  createEffect(
    () => (engaged() ? e.seed() : null),
    seed => {
      if (!seed) return;
      const timer = setTimeout(() => askCredit(seed), DESCRIBE_MS);
      return () => clearTimeout(timer);
    }
  );

  /* The cards of an answer come a few in a turn, each into the place kept for it, and another answer's, or another
     order's, take theirs the same way: a dozen at once hold a phone's press for a good part of a second, and an answer
     often lands with the reader's first press, or with the one after an edit. On the way back to a page they are there
     at once, or their places are. */
  const [laid, setLaid] = createSignal<readonly (Item | null)[] | null>(
    untrack(() => (props.whole ? like() : null))
  );
  const layMore = () => {
    const next = untrack(like);
    const was = untrack(laid);
    if (!next) return;
    const until = performance.now() + CARDS_MS;
    const now = next.map((_, i) => was?.[i] ?? null);
    setLaid(now);
    for (const [i, item] of next.entries()) {
      if (now[i] === item) continue;
      now[i] = item;
      setLaid([...now]);
      flush();
      if (performance.now() >= until) break;
    }
    if (next.some((item, i) => now[i] !== item)) inTurn(layMore, untrack(inView));
  };
  createEffect(
    () => ({ next: like(), coming: failed() !== e.seed(), print: printing() }),
    ({ next, coming, print }) => {
      const back = untrack(props.returning);
      if (next && !back && !print) return inTurn(layMore, untrack(inView));
      setLaid(next ?? (back && coming ? PLACES : null));
    }
  );
  /* the clock the cards' ages are told against */
  const now = Date.now();
  /* once the page plays an effect, its cards' pictures are made ready before the cards come: their code and their
     stills', so a card shows the effect from its first frame, never the gradient first */
  createEffect(
    () => e.effects.kind(),
    kind => {
      if (!kind) return;
      void EffectArt.preload();
      void import("./EffectArt.tsx").then(m => m.preloadEffectArt(kind)).catch(() => {});
    }
  );
  /** One of the palettes like this one, as a list's card: liked, selected, collected, taken and opened from here. */
  const card = (item: () => Item, position: number) => {
    const palette = createMemo(() => drawnIn(itemDrawn(item()), listed()));
    const seed = () => item().kseed;
    /* while the page's picture plays an effect, each card plays it too: its still at rest, moving while it is lit */
    const decoded = createMemo(() => decodePalette(seed()));
    const playing = () => (decoded() ? e.effects.kind() : null);
    /* a picture that lets the list through (engine/effect.ts effectBare: a blob with no ground of its own, the strings
       on a translucent or clear one) stands on the list with none */
    const bare = () => {
      const kind = playing();
      return !!kind && effectBare(kind, e.effects.settings(kind).look);
    };
    const pictureLabel = () => {
      const kind = playing();
      return kind
        ? t("{name}, {style}", { name: sheetName(seed(), palette()), style: effectLabel(kind) })
        : undefined;
    };
    const words = () => cardWords(palette(), {}, playing());
    /* a card opens its palette playing what the card plays, so the editor shows the card's picture, and a save keeps
       it so */
    const played = () => (playing() ? e.effects.effect() : null);
    const address = () =>
      seedAddress({ seed: seed(), view: { ...palette(), size: e.size() }, effect: played() });
    const saved = () => {
      const look = savedLook(seed(), palette(), played());
      return look ? { ...palette(), look } : palette();
    };
    const similar = () => similarHref(seed(), rememberedView());
    /* a card's pictures are the stage's size once the reader set one, and its files' addresses name it */
    const taken = (): Taken => {
      const decoded = decodePalette(seed());
      return {
        ...palette(),
        size: e.size(),
        pixels: e.size() ? props.taken().pixels : DEFAULT_SIZE,
        stops: decoded ? sampleStops(decoded, palette().steps) : [],
        /* a card's copies follow its picture, and a copy for Figma names its frame as the card names the palette */
        effect: e.effects.effect(),
        name: sheetName(seed(), palette())
      };
    };
    const count = (action: "copy" | "download", format: string) =>
      useTaken(action, format, PLACE, [palette()], { position });
    /* where no picture can go on the clipboard, the file is saved instead */
    const copy = (f: Format) =>
      copyOrSave(f, taken()).then(
        done => {
          if (done === "downloaded")
            toast(t("Images can't be copied here, so the file was downloaded."));
          count(done === "copied" ? "copy" : "download", f);
          return done === "copied";
        },
        (reason: unknown) => copied(Promise.reject(reason))
      );
    return (
      <PaletteCard
        seed={seed()}
        name={sheetName(seed(), palette())}
        stops={cardPicture(palette()).stops}
        style={cardPicture(palette()).style}
        at={cardPicture(palette()).at}
        grain={cardPicture(palette()).grain}
        blur={playing() && palette().soft ? effectSoftShare(palette().soft ?? 0) : undefined}
        angle={palette().angle}
        picture={
          playing()
            ? active => (
                <Loading>
                  <EffectArt
                    kind={playing() ?? "glass"}
                    palette={decoded() ?? e.palette()}
                    settings={e.effects.settings(playing() ?? "glass")}
                    angle={palette().angle}
                    active={active()}
                  />
                </Loading>
              )
            : undefined
        }
        pictureLabel={pictureLabel()}
        bare={bare()}
        href={localHref(address())}
        rel={relTo(localHref(address()))}
        age={relativeAge(item().createdAt, now)}
        title={words().title}
        called={words().called}
        description={words().description}
        credit={creditName(creditOf(seed()))}
        likes={likeCount(seed(), item().likes)}
        liked={liked(seed())}
        likeDisabled={signInUnavailable()}
        onLike={() => {
          const { seed: _, ...shown } = palette();
          toggleLike(seed(), !liked(seed()), {
            view: shown,
            look: savedLook(seed(), shown, played())
          }).catch((reason: unknown) => toast(shownError(reason, msg("Couldn't save."))));
        }}
        selected={selected({ ...palette(), effect: played() })}
        onSelect={() => {
          if (toggle({ ...palette(), effect: played() }) === "made room") toast(roomNote(1));
        }}
        collect={
          <Loading>
            <AddToCollection palette={saved} />
          </Loading>
        }
        similar={{ href: similar(), rel: relTo(similar()), disabled: unreachable(similar()) }}
        onIntent={() => {
          askFacts(seed());
          askCredit(seed());
        }}
        onOpen={event => {
          useOpened(PLACE, palette(), { position });
          /* opened in place, the palette's page is told its own view and which parts were set here */
          inPlace(event, () => {
            const handed = openedFrom(itemDrawn(item()), listed());
            void router.navigate({ href: address(), ...(handed ? { state: handed } : {}) });
          });
        }}
        tools={() => (
          <FormatStrip
            size="sm"
            variant="art"
            copy={played() ? effectCopyFormats(played()!) : STRIP_COPY}
            download={STRIP_FILES}
            swatches={SWATCH_CHIPS}
            link={playing() ? effectLinkFormats(playing()!) : STRIP_FILES}
            onCopy={copy}
            onDownload={f =>
              void saveFormat(f, taken()).then(
                () => count("download", f),
                () => toast(t("Couldn't download the file."))
              )
            }
            onLink={f =>
              copied(copyLink(f, taken())).then(done => {
                if (done) count("copy", `link:${f}`);
                return done;
              })
            }
          />
        )}
      />
    );
  };
  return {
    title,
    /** the collections that hold the palette, and who brought it */
    line: () => (
      <Show when={has("head")}>
        <SheetLine collections={collections()} credit={creditWords(creditOf(e.seed()))} />
      </Show>
    ),
    words: () => (
      <Show when={has("head")}>
        <SheetWords colorName={described()} description={called()?.description} />
      </Show>
    ),
    figures: () => (
      <Show when={has("code")}>
        <SheetFigures
          sources={
            coded()
              ? codeSources(
                  e.palette(),
                  view(),
                  e.seed(),
                  () => ({ facts: props.facts(), opened: props.opened() === e.seed() }),
                  rest,
                  props.written()
                )
              : null
          }
          onCopy={(id, _text, spelling) =>
            props.used("copy", spelling ? `code:${id}:${spelling}` : `code:${id}`)
          }
          colors={has("contrast") ? e.stops() : []}
          contrastCopies={
            <FormatStrip
              size="sm"
              variant="paper"
              copy={CONTRAST}
              download={CONTRAST}
              onCopy={f =>
                copied(copyContrast(f, props.taken(), inks())).then(done => {
                  if (done) props.used("copy", `contrast:${f}`);
                  return done;
                })
              }
              onDownload={f =>
                void saveContrast(f, props.taken(), inks()).then(
                  () => props.used("download", `contrast:${f}`),
                  () => toast(t("Couldn't download the file."))
                )
              }
            />
          }
          inks={inks()}
          onInks={setInks}
          solid={
            has("solid") && (
              <SolidPane
                palette={e.shownPalette()}
                wide={e.wide()}
                steps={e.steps()}
                stepped={e.style().endsWith("Swatches")}
                selection={e.held()}
                onSelect={e.pick}
                onSweep={e.sweep}
                onRestore={e.restore}
                onHover={e.setReading}
                seed={e.seed()}
                style={e.style()}
                angle={e.angle()}
                onTake={(action, f) => props.used(action, `space:${f}`)}
              />
            )
          }
          examples={has("solid") && <ExamplesLink href={examplesPath(e.seed())} />}
        />
      </Show>
    ),
    list: () => (
      <Show when={has("list")}>
        <SheetList
          order={
            <Segmented
              aria-label={t("Order")}
              value={sort()}
              options={[
                { value: "popular", label: t("Popular", { $context: "order" }) },
                {
                  value: "rising",
                  label: rising(),
                  /* its name starts with the words it shows, then says the frame in full */
                  ...(offered().length > 1
                    ? {
                        detail: short(frame()),
                        forms: offered().map(short),
                        name: `${rising()} ${short(frame())}, ${t(FRAMES[frame()].name)}`
                      }
                    : {})
                }
              ]}
              onChange={pickOrder}
            />
          }
          selection={props.selection()}
          foot={<SiteFooter floats />}
          clear={props.clear()}
        >
          <Show
            when={laid()}
            fallback={
              <Show when={inView() && failed() !== e.seed()}>
                <CollectionGroupPlaceholder count={SHOWN} />
              </Show>
            }
          >
            {list => (
              <Show when={list().length}>
                <CollectionGroup
                  title={t("Similar palettes")}
                  href={unreachable(likeHref()) ? undefined : localHref(likeHref())}
                  rel={relTo(localHref(likeHref()))}
                  palettes={list()}
                  card={(item, i) => (
                    <Show when={item()} fallback={<PaletteCardPlaceholder />}>
                      {palette => card(palette, i)}
                    </Show>
                  )}
                  lead={() => <ListAd place="editor" />}
                  whole
                />
              </Show>
            )}
          </Show>
        </SheetList>
      </Show>
    )
  };
}

/** A palette of the answer as it was saved. */
const itemDrawn = (item: Item): Drawn => ({
  seed: item.kseed,
  style: item.style,
  steps: item.steps,
  angle: item.angle
});

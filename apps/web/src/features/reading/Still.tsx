import type { EffectKind } from "@grabient/engine/effect.ts";
import { delocalizePath, localHref, msg, t } from "@grabient/i18n";
import { Button } from "@grabient/ui/Button.tsx";
import { cornersOf, openCorners } from "@grabient/ui/corners.ts";
import { watchTagEdges } from "@grabient/ui/tag-edges.ts";
import { inTurn } from "@grabient/ui/turns.ts";
import { useLocation, useRouter } from "@tanstack/solid-router";
import {
  createEffect,
  createMemo,
  getOwner,
  onCleanup,
  onSettled,
  untrack,
  useContext
} from "solid-js";
import { holdAnchoring } from "../../app/anchor.ts";
import { newerBuild } from "../../app/build-watch.ts";
import { offline } from "../../app/connection.ts";
import { openedOutside } from "../../app/framed.ts";
import { goTo } from "../../app/go.ts";
import { rewriteInPlace, useNavigating } from "../../app/navigation.ts";
import { ShellContext } from "../../app/shell.ts";
import { codeFormat } from "../../lib/color-format.ts";
import { finishReady } from "../../lib/soft-load.ts";
import { account, accountKnown, loginHref, sessionReady } from "../account/session.ts";
import { rememberOpening } from "../collections/navigation.ts";
import { openedFrom } from "../editor/address.ts";
import { playAd } from "../list/ad.ts";
import {
  AppearanceContext,
  cardPlays,
  drafted,
  inOrder,
  type ListView,
  readListView,
  readyCards
} from "../list/appearance.ts";
import { seenStill, useCollectionSeen, useOpened } from "../palette-use/use.ts";
import { loadSelection, selection, selectionRead } from "../selection/selection.ts";
import { type Alive, alive, holdHeight, standIn } from "./alive.ts";
import { inColors, liveColors, spellIn } from "./colors.ts";
import { createStillFeed } from "./feed.ts";
import { createStillField, searchTo } from "./field.ts";
import { goUp, pressInRow, readAhead, rowOfLists, tipAt, wayUp } from "./frame.ts";
import { createLine } from "./line.ts";
import type { Wake } from "./page.tsx";
import {
  loadCards,
  loadControls,
  loadNames,
  loadPictures,
  loadStills,
  loadStrips,
  loadTakeOver,
  loadTyped,
  stillsNow
} from "./parts.ts";
import { openFrom, pageAt, placeIn, searchPageAt } from "./place.ts";
import { createPress, pressAgain, sameControl } from "./press.ts";
import {
  type HeadStill,
  hasStills,
  paintOf,
  picturesIn,
  placeOf,
  playsIn,
  type Reading,
  STILL,
  Unread
} from "./reading.ts";
import {
  type CardParts,
  cardOf,
  holdOffline,
  keptEffect,
  linkIn,
  linkNow,
  paintIn,
  saysMore,
  shownIn,
  stripsOf
} from "./still.ts";
import type { Stills } from "./stills.ts";

/* A page as the server drew it, with the few things a reader does on it answered here by one listener each: a tap opens
   a card's corners, a code is copied, the search field searches, the header's appearance control repaints the pictures
   and then the links, and the next page joins from its own document. What more a card can do (its copies, its
   selection, the palettes like it, an effect that moves) is the card's own component, which takes the card's place as a
   pointer, the keyboard or a finger reaches it. Any other press wakes the page's own components (page.tsx) and is made
   again on them, so a press is never lost and nothing here has to know what every press does. Where the page's own reads
   fail, the page stands and its cards alone come alive.

   The page paints itself in any view of gradients, soft and grain included. An effect's pictures stand as the server's
   stills (stills.ts): one that enters the view, leaves it or is set in any way while it plays wakes the page, whose cards
   draw it in the first frame they stand. */

/** How long a pointer rests on a link before the page it leads to is read: one on its way elsewhere crosses many. */
const REST_MS = 100;
/* whether this browser keeps a selection, read without the selection's code: one that keeps nothing (its cookies blocked)
   has none, and answers the question with an error */
const keepsSelection = (): boolean => {
  try {
    return !!localStorage.getItem("grabient-keyframe-exports");
  } catch {
    return false;
  }
};

export function Still(props: {
  reading: Reading;
  /** draws the page's own components in its place */
  wake: Wake;
  /** asks for their code ahead of that */
  ahead: () => void;
  /** the press made on the page before it could answer one, once */
  early: () => Event | null;
}) {
  const page = untrack(() => props.reading);
  const { host } = page;
  const shell = useContext(ShellContext)!;
  const look = useContext(AppearanceContext)!;
  const router = useRouter();
  const press = createPress(host);
  /* the address while it is this page's. It is the next page's from the press on, and the page being left stands as it is
     until that one has come: the view of a palette opened from a card is none of the list's */
  const address = useLocation();
  const location = createMemo((mine?: ReturnType<typeof address>) => {
    const now = address();
    return mine && placeOf(now) !== placeOf(mine) ? mine : now;
  });
  const owner = getOwner()!;
  const view = () => readListView(location().search as Record<string, unknown>);
  /* what a card's own links are drawn in: the view, and a palette list's page size */
  const cardView = () => {
    const { limit } = location().search as { limit?: number };
    return limit && location().pathname.startsWith("/palettes")
      ? { ...view(), limit: Number(limit) }
      : view();
  };
  const main = host.querySelector("main")!;
  const said = main.querySelector<HTMLElement>("p[aria-live]");
  const line = createLine(said, page);
  /* whether the line says that code did not come, which stands until some does */
  let failing = false;
  const say = (message: string, error?: boolean) => {
    failing = false;
    line("press", message, error);
  };
  const came = () => {
    if (failing) say("");
  };

  /* Code that does not come, or a read of the page's own that fails, leaves the page as it stands and says so. After a
     deploy the code never will: the page loads again, at the reader's depth, with the build that has it. */
  const lost = (reason?: unknown) => {
    // a page that has been left has nothing to say, and its reader's next one is not loaded again for it
    if (!host.isConnected) return;
    if (newerBuild() && !offline()) return globalThis.location.reload();
    say((reason instanceof Unread && reason.message) || t("Something went wrong. Try again."));
    failing = true;
  };
  /* what nobody pressed stands as it is where its code does not come */
  const quiet = () => {};

  shell.paint(() => paintOf(host, view()));
  const { slug } = untrack(() => pageAt(router));
  /** the words the address searches */
  const addressWords = () => String((location().search as { q?: unknown }).q ?? "").trim();

  /* a list says so while the next page is on its way, as the page's own components do (gallery/Palettes.tsx) */
  const navigating = useNavigating();
  if (host.querySelector("[data-mark]"))
    createEffect(
      () => navigating() && placeOf(address()) !== placeOf(location()),
      moving => {
        const searched = untrack(() => location().pathname === "/" && addressWords());
        line("moving", moving ? t(searched ? msg("Searching…") : msg("Updating…")) : "");
        host.querySelector("[aria-busy]")?.setAttribute("aria-busy", String(moving));
      }
    );

  const field = main.querySelector<HTMLInputElement>('search input[type="search"]');
  /* a page nobody pressed for waits while the reader is in the field, until a press needs it */
  let hurry = () => {};
  onCleanup(() => hurry());
  const leftField = () =>
    new Promise<void>(left => {
      if (!field || document.activeElement !== field) return left();
      hurry = left;
      field.addEventListener("blur", () => left(), { once: true });
    });
  const readyAhead = () => {
    // as it is asked: a choice stands in the draft until the address has it, and for a moment between in neither
    const now = untrack(() => [view(), look.draft(), look.peekedEffect()] as const);
    return loadTakeOver()
      .then(part => part.readyAhead(host, ...now))
      .catch(quiet);
  };
  /* the page's own components, and the press that asked for them made again on the same control */
  let carried: (() => void) | undefined;
  const wake = async (
    control?: Element,
    patient = false,
    failed: (reason: unknown) => unknown = lost
  ) => {
    const same = control && sameControl(host, control);
    const again = control && pressAgain(host, control);
    const at = globalThis.location.pathname;
    if (!patient) hurry();
    const ahead = readyAhead();
    try {
      const stands = await props.wake(untrack(location), async () => {
        const { carry } = await loadTakeOver();
        if (patient) await leftField();
        await ahead;
        await readyAhead();
        await press.ended();
        if (!host.isConnected) return;
        // its components count its collection as seen no second time
        if (slug) seenStill(slug);
        carried = carry(host, untrack(addressWords), router);
        holdHeight();
      });
      if (!stands) return;
    } catch (reason) {
      return void (await failed(reason));
    }
    // the page stands in its own place once the write that drew it has settled
    await new Promise(requestAnimationFrame);
    if (globalThis.location.pathname !== at) return;
    // the selection's screen opens at its own top, with its own focus
    if (!("selection" in untrack(location).search)) carried?.();
    carried = undefined;
    same?.(document)?.focus({ preventScroll: true });
    again?.(document);
  };

  /* the links and names of the page, or of a part of it, in the view it says, and a collection's strips of colors, whose
     number and names go with it. Two views may be set before their code has come, in either order: each is written in the
     one the page says by then */
  const sayIn = (at: HTMLElement) => {
    const next = () => JSON.parse(page.said!) as ListView;
    linkIn(at, next());
    void loadNames()
      .then(({ nameIn }) => nameIn(at, next()))
      .catch(quiet);
    if (stripsOf(at))
      void loadStrips()
        .then(({ stripsIn }) => stripsIn(at, page.view, next()))
        .catch(quiet);
  };
  /* a card's own component in the card's place. The still card is kept: it stands again once the page is left, so a
     page returned to is the page the server drew, with nothing in it that no longer answers */
  const live = new Map<HTMLElement, { still: HTMLElement; said?: string; end: () => void }>();
  const waking = new Map<HTMLElement, Promise<HTMLElement>>();
  let stopPainting = () => {};
  /* the code a card's picture is drawn with in the view on screen: an effect's, the view's or its own as its save kept
     it, and a soft's. Without it the card would stand empty, or plain, a moment */
  const drawable = (own: CardParts["own"]) => {
    const now = untrack(() => drafted(view(), look.draft()));
    const plays = cardPlays(now, own.seed, keptEffect(own));
    return Promise.all([plays && readyCards(plays.kind), finishReady(shownIn(own, now))]);
  };
  const wakeCard = ({ card, art, own }: CardParts): Promise<HTMLElement> => {
    if (live.has(card)) return Promise.resolve(card);
    const asked = waking.get(card);
    if (asked) return asked;
    const woken = Promise.all([loadCards(), drawable(own)]).then(async ([{ drawCard }]) => {
      came();
      await press.ended();
      if (!host.isConnected || !host.contains(card)) return card;
      const held = document.activeElement;
      const same = held && card.contains(held) ? sameControl(card, held) : null;
      // a picture that plays does so while the pointer is on it: the line beneath is none of it, nor a finger's last tap
      const hovered = !finger && art.matches(":hover");
      holdHeight();
      const drawn = drawCard({
        card,
        own,
        view: cardView,
        place: () => placeIn(router, card),
        say,
        owner
      });
      const wasOpen = cornersOf(card);
      card.remove();
      live.set(drawn.element, { still: card, said: page.said, end: drawn.end });
      if (wasOpen) {
        openCorners(drawn.element.querySelector<HTMLElement>("[data-own]")!.parentElement!);
        saysMore(drawn.element);
      }
      same?.(drawn.element)?.focus({ preventScroll: true });
      if (hovered)
        drawn.element
          .querySelector("[data-own]")!
          .dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      return drawn.element;
    });
    waking.set(card, woken);
    const done = () => waking.delete(card);
    void woken.then(done, done);
    return woken;
  };
  /* a press on a card, made on the card's own component. Where the page's own took this one's place while the code came
     (an account's, which is known a moment after the page), it is made on that page's card */
  const pressCard = async (parts: CardParts, control: Element) => {
    const again = pressAgain(parts.card, control);
    const at = globalThis.location.href;
    const drawn = await wakeCard(parts);
    if (host.isConnected) return again(drawn);
    for (let frame = 0; frame < 120 && globalThis.location.href === at; frame++) {
      const card = document.querySelector<HTMLElement>(
        `main article:has([data-own^="${CSS.escape(parts.own.seed)} "])`
      );
      if (card) return again(card);
      await new Promise(requestAnimationFrame);
    }
  };
  /* the cards alone, each by its own component, where the page's own reads fail (takeover.ts) */
  let byCards = false;
  const wakeCards = async () => {
    byCards = true;
    await readyAhead();
    await (await loadTakeOver()).wakeCards(host, wakeCard);
  };
  onCleanup(() => {
    // one that joined cards began too, which would call the page painted after a card is put back in its old picture
    stopPainting();
    for (const [element, { still, said, end }] of live) {
      element.replaceWith(still);
      end();
      // the view may have changed over it: its links and names take the page's now, its picture as the page is returned to
      if (said !== page.said) sayIn(still);
      page.painted = "";
    }
    live.clear();
  });

  /* the cards the reader's selection holds wear its check, which only their own component draws */
  const showChosen = (chosen: ReturnType<typeof selection>) => {
    if (!chosen.length) return;
    const seeds = new Set(chosen.map(palette => palette.seed));
    for (const picture of picturesIn(host)) {
      const card = cardOf(picture);
      if (card && seeds.has(card.own.seed) && !live.has(card.card))
        void wakeCard(card).catch(quiet);
    }
  };

  /* An effect that enters the view, by a tile rested on or chosen or by the address, or leaves it, and anything set while
     one plays, is the page's own components' to draw. This page keeps what it shows until they stand */
  const turned = () => {
    if (look.peekedEffect()) return true;
    const draft = look.draft();
    return page.view.effect
      ? !!draft || !!look.peek() || playsIn(view()) !== playsIn(page.view)
      : !!(draft?.effect ?? view().effect);
  };
  /* The pictures in the view on screen. Those far from the reader take a moment: one view's never land after the next
     one's, and a page left before they are painted paints them when it is returned to */
  const asIn = (
    { style, steps, angle, soft, grain }: ListView,
    draft: ReturnType<typeof look.draft> = null,
    peek: ReturnType<typeof look.peek> = null
  ) => JSON.stringify([style, steps, angle, soft, grain, draft, peek]);
  const drawnAs = () => asIn(view(), look.draft(), look.peek());
  const paintPage = () => {
    stopPainting();
    const as = untrack(drawnAs);
    page.painted = "";
    stopPainting = paintIn({
      host,
      pictures: picturesIn(host),
      view: untrack(view),
      draft: untrack(look.draft),
      peek: untrack(look.peek),
      wake: card => void wakeCard(card).catch(quiet),
      done: () => {
        page.painted = as;
      }
    });
    return stopPainting;
  };

  /* the effects' stills, the server's and the ones its page left to the browser, once a card shows one */
  let stills: Stills | undefined;
  let gone = false;
  onCleanup(() => {
    gone = true;
    stills?.end();
  });
  const showStills = (told: readonly HeadStill[], nodes?: readonly Node[]) => {
    const start = (part: NonNullable<ReturnType<typeof stillsNow>>) => {
      if (gone) return;
      part.tellStills(told);
      if (stills) stills.add(nodes ?? []);
      else stills = part.drawStills(host);
    };
    const now = stillsNow();
    if (now) start(now);
    else void loadStills().then(start).catch(quiet);
  };

  /* the way to ask again for what of the list did not come, beside why it did not */
  let retry: Alive | null = null;
  const letRetryGo = () => {
    retry?.element.remove();
    retry?.end();
    retry = null;
  };
  onCleanup(letRetryGo);
  const feed = createStillFeed({
    host,
    at: () =>
      untrack(location) as { pathname: string; search: { page?: unknown; limit?: unknown } },
    view: () => untrack(view),
    words: () => untrack(addressWords),
    say: ({ loading, reason, again }) => {
      line("list", reason, true);
      line("more", loading ? t("Loading more…") : "");
      if (!reason) return letRetryGo();
      if (retry) return;
      retry = alive(owner, () => (
        <Button size="sm" onClick={again}>
          {t("Retry")}
        </Button>
      ));
      said?.after(retry.element);
    },
    joined: (nodes, drawn) => {
      const parts = nodes.filter(node => node instanceof HTMLElement);
      if (parts.some(hasStills)) showStills(drawn.stills, parts);
      // they stand in the view they were asked for in, which the page may have left since
      if (!untrack(turned) && asIn(drawn.view) !== untrack(drawnAs)) paintPage();
      const said = JSON.stringify(drawn.view);
      if (page.said && page.said !== said) for (const part of parts) sayIn(part);
      if (byCards) void wakeCards().catch(quiet);
      showChosen(untrack(selection));
    }
  });
  /* The parts of the page that have a component of their own, each drawn once it is reached: one that is under way or
     stands, by the part's own element, or what finds it for one the page has once */
  const parts = new Map<string | HTMLElement, Promise<Alive | null>>();
  const drawPart = <T extends Alive>(
    at: string | HTMLElement,
    load: () => Promise<(still: HTMLElement) => T>
  ): Promise<T | null> => {
    const asked = parts.get(at);
    if (asked) return asked as Promise<T | null>;
    const made = load().then(async draw => {
      came();
      await press.ended();
      const still = typeof at === "string" ? host.querySelector<HTMLElement>(at) : at;
      if (!still?.isConnected) return null;
      const held = document.activeElement;
      const same = held && still.contains(held) ? sameControl(still, held) : null;
      const part = draw(still);
      same?.(part.element)?.focus({ preventScroll: true });
      return part;
    });
    parts.set(at, made);
    made.catch(() => parts.delete(at));
    return made;
  };
  onCleanup(() => {
    for (const made of parts.values()) void made.then(part => part?.end(), quiet);
  });
  /* the row of tags, once a pointer, the keyboard or typed words reach it */
  const tags = () =>
    drawPart("[data-tags]", async () => {
      const { drawTags } = await loadTyped();
      return row =>
        drawTags({
          row,
          page: untrack(() => searchPageAt(router)),
          open: slug => openFrom(router, slug),
          to: searchTo(router, () => untrack(view)),
          view: () => untrack(view),
          client: router.options.context.queryClient,
          owner
        });
    });
  /* a collection's own presses and the strip of its files */
  const controls = (at: HTMLElement) =>
    drawPart(at, async () => {
      const { drawControls } = await loadControls();
      return at => drawControls({ at, host, slug: slug!, view, say, owner });
    });
  /* their code comes in an idle moment, once the reader moves on the page */
  const loadThem = () => void loadControls().catch(quiet);
  const readControls = () => {
    inTurn(loadThem);
  };
  /* the footer's menu of languages */
  const languages = () =>
    drawPart("[data-languages]", async () => {
      const { LanguageMenu } = await import("../../app/LanguageMenu.tsx");
      const menu = () => (
        <LanguageMenu path={shell.here} languages={props.reading.languages} disabled={offline()} />
      );
      return still => standIn(still, alive(owner, menu));
    });
  /* the part an element stands in, and what draws it: a collection's by its buttons, and not for an account, whose are the
     live page's */
  const partAt = (at: Element): [HTMLElement, () => Promise<Alive | null>] | null => {
    const row = at.closest<HTMLElement>("[data-tags]");
    if (row) return [row, tags];
    const menu = at.closest<HTMLElement>("[data-languages]");
    if (menu) return [menu, languages];
    const own =
      slug && !account() && !at.closest("[data-alive]")
        ? at.closest("button")?.closest<HTMLElement>("[data-actions], [data-files]")
        : null;
    return own ? [own, () => controls(own)] : null;
  };
  createStillField({
    host,
    router,
    say,
    view: () => untrack(view),
    words: () => untrack(addressWords),
    wake,
    tags
  });

  untrack(() => rowOfLists(host, router, view));
  if (slug) onSettled(() => useCollectionSeen(slug));

  /* a public collection's palettes are counted as a reader has them on screen */
  if (slug)
    onSettled(() => {
      void import("../palette-use/seen.ts").then(({ watchCard }) => {
        for (const cell of host.querySelectorAll("[data-item]"))
          watchCard(
            cell,
            () => (host.isConnected ? slug : undefined),
            () => cardOf(cell.querySelector("article"))?.own.seed ?? ""
          );
      }, quiet);
    });

  /* a palette opened from its card: counted, and its page told the palette's own view and which parts the list set over
     it, as its card's component tells it */
  const opened = ({ card, own }: CardParts) => {
    const now = untrack(view);
    const { place, at } = placeIn(router, card);
    if (at.collection) rememberOpening(own.seed, at.collection);
    useOpened(place, shownIn(own, now), at);
    return openedFrom(own, now);
  };
  /* the link under the pointer or the keyboard, whose page is read ahead of the press once it has rested there */
  let ahead: Element | null = null;
  let resting: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(resting));
  const restOn = (link: HTMLAnchorElement | null) => {
    if (link === ahead) return;
    ahead = link;
    clearTimeout(resting);
    if (!link) return;
    resting = setTimeout(() => {
      if (link.matches(":hover, :focus-visible")) readAhead(link, router);
      // left for what stands outside the page, which says nothing here
      else ahead = null;
    }, REST_MS);
  };

  const signIn = () => {
    const to = loginHref();
    if (!openedOutside(to)) goTo(localHref(to));
  };

  let finger = false;
  const onDown = (e: PointerEvent) => {
    finger = e.pointerType === "touch";
  };
  const onClick = (e: MouseEvent) => {
    if (owed) takeOver();
    if (e.defaultPrevented || !(e.target instanceof Element)) return;
    const next = untrack(() => drafted(view(), look.draft()));
    if (JSON.stringify(next) !== page.said) linkNow(host, e.target, next);
    // a thumb, on a card that is alive too: an account's vote is its own page's to cast, anybody else signs in
    const thumb = e.target.closest<HTMLElement>("fieldset[data-for] button");
    if (thumb) {
      const at = globalThis.location.pathname;
      return void accountKnown().then(() => {
        // whoever has opened another page by then is asked nothing there
        if (globalThis.location.pathname !== at) return;
        return account() ? wake(thumb) : signIn();
      });
    }
    // a part that is alive answers for itself
    if (e.target.closest("[data-alive]")) return;
    const card = cardOf(e.target);
    const control = e.target.closest<HTMLElement>("button, a[href], summary");
    if (!control) {
      if (!card?.art.contains(e.target) || !finger) return;
      openCorners(card.art);
      /* the corners show in the press's own frame, and what more the card has stands there a moment later */
      inTurn(() => void wakeCard(card).catch(lost), true);
      return;
    }
    if (control.localName === "a") {
      const plain = !(e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
      if (plain && (feed?.press(control) || pressInRow(control, router, () => untrack(view))))
        return e.preventDefault();
      const href = control.getAttribute("href") ?? "";
      if (!card || !delocalizePath(href).path.startsWith(`/${card.own.seed}`)) return;
      const state = opened(card);
      if (!state || !plain) return;
      e.preventDefault();
      void router.navigate({ href, state });
      return;
    }
    if (control.closest("[data-top]")) return goUp();
    const part = partAt(control);
    if (part) {
      const [at, draw] = part;
      const again = pressAgain(at, control);
      const within = globalThis.location.pathname;
      return void draw()
        .then(drawn => {
          if (drawn) return again(drawn.element);
          // the live page took this one's place while the code came
          if (!host.isConnected && globalThis.location.pathname === within) return wake(control);
        })
        .catch(lost);
    }
    if (!main.contains(control) || control.closest("form")) return;
    if (sessionReady() && !account() && pressInRow(control, router, () => untrack(view))) return;
    // whose own list a press asks for is known in a moment, long before the page's own components would stand
    if (!sessionReady() && control.closest("main nav")) {
      const again = pressAgain(host, control);
      const within = globalThis.location.pathname;
      return void accountKnown().then(() => {
        if (globalThis.location.pathname === within) again(host.isConnected ? host : document);
      });
    }
    // a color's code, or how codes are written
    if (inColors(control)) return;
    if (control.hasAttribute("aria-pressed") && sessionReady() && !account()) return signIn();
    if (card) return void pressCard(card, control).catch(lost);
    void wake(control);
  };
  const reach = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    if (e instanceof PointerEvent && e.pointerType === "touch") return;
    restOn(e.target.closest<HTMLAnchorElement>("main nav a[href], [data-group] h2 a[href]"));
    const part = partAt(e.target);
    if (part) return void part[1]().catch(quiet);
    const card = cardOf(e.target);
    if (card && !live.has(card.card)) void wakeCard(card).catch(quiet);
    else if (!card) tipAt(e.target, e, owner);
  };

  onSettled(() => {
    const stop = new AbortController();
    const on = { signal: stop.signal };
    host.addEventListener("pointerdown", onDown, on);
    host.addEventListener("click", onClick, on);
    host.addEventListener("pointerover", reach, on);
    host.addEventListener("focusin", reach, on);
    if (slug)
      for (const move of ["scroll", "pointerdown", "pointermove", "keydown"])
        addEventListener(move, readControls, { ...on, once: true, passive: true });
    const leaveTop = wayUp(host);
    const still = main.querySelector<HTMLElement>("[data-tags]");
    const leaveTags = still ? watchTagEdges(still) : () => {};
    const leaveAnchor = host.querySelector("[data-count]") ? holdAnchoring() : () => {};
    const leaveAds = [...host.querySelectorAll<HTMLElement>("[data-ad]")].map(art =>
      playAd(art, owner)
    );
    const leaveColors = liveColors(host);
    if (hasStills(host)) showStills(page.stills);
    /* a pointer that can light a card finds its component and its effect's player here, as the live page has them once it
       rests */
    const kinds = new Set(
      [...host.querySelectorAll<HTMLElement>(`article [data-kind]:has(${STILL})`)].map(
        art => art.dataset.kind as EffectKind
      )
    );
    const leaveReady =
      kinds.size && matchMedia("(hover: hover)").matches
        ? inTurn(() => {
            void loadCards().catch(quiet);
            for (const kind of kinds) void readyCards(kind).catch(quiet);
          })
        : () => {};
    /* the last press made while the app was on its way, made again now that it is answered: a button's, or a finger's
       on a card's picture. A link has led on by itself */
    const early = props.early();
    if (early?.target instanceof Element && host.contains(early.target)) {
      const control = early.target.closest<HTMLElement>("button, a[href], summary");
      if (control?.localName === "button") control.click();
      else if (!control && (early as PointerEvent).pointerType === "touch") {
        finger = true;
        early.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      }
    }
    if ("selection" in untrack(location).search || keepsSelection()) loadSelection();
    return () => {
      stop.abort();
      leaveTop();
      leaveTags();
      leaveAnchor();
      leaveColors();
      leaveReady();
      for (const leave of leaveAds) leave();
    };
  });

  /* the header's control: the pictures at once, the links once the address has the view, and the names after them. The
     page stands as the server drew it until one of them changes */
  page.painted ??= asIn(page.view);
  page.said ??= JSON.stringify(page.view);
  createEffect(
    () => (turned() ? null : drawnAs()),
    as => {
      if (as !== null && as !== page.painted) return paintPage();
    }
  );
  createEffect(
    () => JSON.stringify(view()),
    now => {
      if (now === page.said) return;
      const later = setTimeout(() => {
        page.said = now;
        sayIn(host);
      }, 60);
      return () => clearTimeout(later);
    }
  );
  /* what that takes is asked for as the reader reaches for the control: the components, and what draws their cards */
  look.whenReached(() => {
    props.ahead();
    void loadTakeOver().catch(quiet);
    void loadPictures().catch(quiet);
    void loadStills().catch(quiet);
  });
  let turning = false;
  createEffect(
    () => (turned() ? `${drawnAs()} ${look.peekedEffect()?.kind}` : null),
    asked => {
      // cards that are alive one by one follow the control by themselves
      if (!asked || turning || byCards) return;
      turning = true;
      // a tile rested on is no press: where the code does not come, the page stands as it is
      const failed = untrack(look.peekedEffect) ? quiet : lost;
      void wake(undefined, false, reason => wakeCards().catch(() => failed(reason))).finally(() => {
        turning = false;
      });
    }
  );
  /* the codes of a page's colors, in the spelling the reader chose, before one is seen in another */
  createEffect(codeFormat, kind => spellIn(host, kind));

  /* an address that asks for a selection there is none of lets the word go */
  createEffect(
    () => "selection" in location().search && selectionRead() && !selection().length,
    empty => {
      if (empty)
        rewriteInPlace(
          router.buildLocation({
            to: untrack(location).pathname,
            search: (was: Record<string, unknown>) => inOrder(was, { selection: undefined })
          } as never).publicHref
        );
    }
  );

  /* the reader's selection shows its checks on the cards that hold it, its press at the end of the row, and its screen
     over the page once the address asks for it */
  let choosing: Promise<() => void> | null = null;
  onCleanup(() => void choosing?.then(end => end(), quiet));
  createEffect(selection, chosen => {
    if (!chosen.length) return;
    showChosen(chosen);
    /* its press stands from the first palette on, and leaves with the last by itself */
    choosing ??= loadCards().then(({ drawSelection }) =>
      host.isConnected
        ? drawSelection({ host, say, paint: () => paintOf(host, view()), owner })
        : () => {}
    );
    choosing.catch(() => {
      choosing = null;
    });
  });
  /* an account's own page is the live one, which nobody pressed for: where its reads fail the page stands and says
     nothing, its cards alive with the account's hearts, until the reader's next press asks again. With no connection
     nothing could fill it: the cards come alive so from the account's copy, and the ways to what needs the server are
     held until it returns */
  let owed = false;
  const takeOver = () => {
    owed = false;
    void wake(undefined, true, () => wakeCards().catch(quiet)).then(() => {
      owed = host.isConnected;
    });
  };
  const known = createMemo(() => !!account());
  createEffect(
    () => (offline() ? "held" : known() ? "known" : ""),
    now => {
      if (now === "known") takeOver();
      if (now !== "held") return;
      if (untrack(known)) void wakeCards().catch(quiet);
      return holdOffline(host);
    }
  );
  return null;
}

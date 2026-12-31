import { gradientCss } from "@grabient/engine/css.ts";
import { isSwatchStyle, type Style } from "@grabient/engine/view.ts";
import { isServer } from "@solidjs/web";
import { createSignal, type Element, onSettled, Show, untrack, useContext } from "solid-js";
import { BarRim } from "./BarRim.tsx";
import { Button } from "./Button.tsx";
import { cornersOf, openCorners } from "./corners.ts";
import hidden from "./hidden.module.css";
import { Icon } from "./Icon.tsx";
import { msg, t } from "./i18n.ts";
import { Like } from "./Like.tsx";
import styles from "./PaletteCard.module.css";
import { stillCard } from "./PaletteCard.still.ts";
import { fingers } from "./pointer.ts";
import { StillContext } from "./still.ts";
import { tooltip } from "./Tooltip.tsx";
import { inTurn } from "./turns.ts";

export interface PaletteCardProps {
  seed: string;
  /** what the palette is called, in the reader's language: each card reads differently to a screen reader */
  name: string;
  /** the stops the list draws, already sampled at its steps */
  stops: readonly string[];
  style: Style;
  angle: number;
  /** each stop's place along the line, where the view is soft (engine/soft.ts): the stops are its blurred ones */
  at?: readonly number[];
  /** the grain over the picture: one tile at full strength (engine/grain.ts), as a CSS image, at the grain's
      opacity, so a grain being set changes no file and nothing flickers as one comes; none for none */
  grain?: { image: string; opacity: number };
  /** a soft view's blur of the picture over the gradient (an effect's: engine/view.ts effectSoftShare), its sigma a
      share of the card's width; the gradient stands under it, where its edges go */
  blur?: number;
  /** where Edit leads: the palette's page, in the reader's language and the view the card draws */
  href: string;
  /** Edit's relation to its page: nofollow where the index keeps the palette's page out */
  rel?: string;
  /** how old, as the list says it */
  age: string;
  /** what the palette is called where it has a title: it takes the age's place under the pointer or the keyboard's
      focus, and while a finger has the card open */
  title?: string;
  /** under a title of other words, what the palette's colors call it in the reader's language: the title's tooltip
      says it first */
  called?: string;
  /** what is said of the palette: the title's tooltip, before the age */
  description?: string;
  /** who brought the palette to Grabient, by name ("Grabient", or a person's username): said after the age, where the
      title's tooltip says the age, and with no title after the age itself while the card is open */
  credit?: string;
  /** the card's owner names the palette here: the title's place offers the title to change, or a way to add one, and
      `onName` is called with the words kept, "" to take the title away */
  naming?: { max: number; onName: (title: string) => void };
  likes: number;
  liked?: boolean;
  onLike?: () => void;
  /** the like needs the server and there is none: signed out and offline */
  likeDisabled?: boolean;
  /** in the selection: the corner shows a check */
  selected?: boolean;
  onSelect?: () => void;
  /** the selection's own view: the toggle alone, always shown */
  selectable?: boolean;
  /** Edit was pressed, before the editor opens */
  onOpen?: (e: MouseEvent) => void;
  /** where Similar palettes leads, beside Edit: the palettes like this one, as a search of a list. It comes with the
      hover tools, so a list's markup and its links stay as the server sends them; `disabled` while that page needs a
      server there is none of */
  similar?: { href: string; rel?: string; disabled?: boolean };
  /** the pointer or the focus reached the card, or a finger's tap opened it: Edit shows, and a press may follow */
  onIntent?: () => void;
  /** presses beside Edit: an admin's curation, a collection owner's removal, or the Undo of one */
  lead?: Element;
  /** under the check once the palette is selected: Add to collection */
  collect?: Element;
  /** the copies, the downloads and the links: mounted with the hover tools */
  tools?: () => Element;
  /** before the heart: the reader's say on how the palette fits */
  fit?: Element;
  /** taken out of its collection a moment ago: it stands where it stood, faded, with only `lead` over it */
  removed?: boolean;
  /** the palette as its list holds it, said on the picture: its seed and its own style, steps and angle, which the page
      reads where it stands as the server drew it */
  own?: string;
  /** a state held at rest, for the design document: lit, with its tools shown */
  state?: "hover";
  /** a picture over the gradient, in its place (the editor's sheet while its picture plays fluted glass or a blob),
      told whether the pointer or the keyboard's focus is in the card, so it may move only then */
  picture?: (active: () => boolean) => Element;
  /** what a screen reader calls that picture */
  pictureLabel?: string;
  /** the picture stands on the list with no ground of its own (a blob with none, or one the page shows through, the
      strings on such a ground): no gradient under its soft edges */
  bare?: boolean;
  /** a style previewed on every card: the gradient shows over the picture, which stays as it is under it */
  peek?: boolean;
  /** the card's element, for a list that watches where it stands */
  ref?: (el: HTMLElement) => void;
}

/** One palette in a list: its picture, then its age and its like. Hover or focus inside the picture shows the
    tools on it, and a picture that plays moves; nothing else does, and nothing is lit under it, whatever the picture
    is drawn as.
    Under the pointer, the keyboard's focus or a finger's tap, a palette's title stands where its age stood, and its
    owner may write one there.
    On touch a tap on the picture shows Edit, Similar palettes, the plus and the copies, one card at a time, and nothing is
    lit: a finger's hover stays where it last tapped. The picture is no link: Edit opens the editor. The hover tools,
    Similar palettes among them, stay out of the server's markup and hydration, where they would be most of a list's
    weight, and mount in idle time or as soon as the pointer or focus reaches the card. */
export function PaletteCard(props: PaletteCardProps) {
  if (isServer && useContext(StillContext)) {
    const still = stillCard(props);
    if (still) return still;
  }
  const [armed, setArmed] = createSignal(untrack(() => props.state === "hover"));
  const arm = () => setArmed(true);
  onSettled(() => (armed() ? undefined : inTurn(arm)));
  /* on a finger's screen the copies are made for the card a finger opened, or the keyboard is in, alone: made for every
     card they would be most of a phone's work on a list */
  const [copies, setCopies] = createSignal(false);
  const art = () => gradientCss(props.stops, props.style, props.angle, undefined, props.at);
  /* a mouse or a pen is in the picture, or the keyboard's focus is within it: a picture that plays moves only then.
     The focus that leaves as a route takes the card away is told inside Solid's commit */
  let over = false;
  let within = false;
  const [active, setActive] = createSignal(false, { ownedWrite: true });
  const light = () => setActive((over || within) && !untrack(() => props.removed));
  const inside = (e: PointerEvent | FocusEvent) =>
    (e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null);
  let finger = false;
  const tap = (e: MouseEvent) => {
    if (!finger || (e.target as HTMLElement).closest("a, button")) return;
    openCorners(e.currentTarget as HTMLElement);
    // the copies, and what the open card asks for (who brought it, what is known of it), wait until its corners are drawn
    inTurn(() => {
      setCopies(true);
      props.onIntent?.();
    }, true);
  };
  /* when and by whom, the age first: the title's tooltip says it on its quieter line, under what the palette's colors
     call it and what is said of it. With no title, the age says who itself while the card is open, and a description
     is the age's own tooltip */
  const whenBy = () => [props.age, props.credit].filter(Boolean).join(" · ");
  const said = () => ({
    text: [props.called, props.description].filter(Boolean).join("\n"),
    quiet: whenBy()
  });
  const untitled = () => !props.title && !props.naming;
  const aside = () =>
    untitled() && props.description ? { text: props.description, quiet: whenBy() } : null;
  const renameLabel = () => (props.title ? t("Rename {title}", { title: props.title }) : undefined);
  /* the owner's field in the title's place: Enter or leaving it keeps what it holds, Escape lets it go */
  const [naming, setNaming] = createSignal(false);
  let field: HTMLInputElement | undefined;
  let press: HTMLButtonElement | undefined;
  const named = (keep: boolean, back: boolean) => {
    if (!naming()) return;
    const words = field?.value.trim() ?? "";
    setNaming(false);
    if (keep && words !== (props.title ?? "")) props.naming?.onName(words);
    if (back) queueMicrotask(() => press?.focus());
  };
  return (
    <article
      ref={el => props.ref?.(el)}
      class={styles.card}
      aria-label={t(props.removed ? msg("{name} palette, removed") : msg("{name} palette"), {
        name: props.name
      })}
      onFocusIn={e => {
        arm();
        if (cornersOf(e.currentTarget) || e.target.matches(":focus-visible")) setCopies(true);
        props.onIntent?.();
      }}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: a finger's tap opens
          the corners that hover opens for a mouse; the keyboard reaches the same presses by Tab, and focus shows them */}
      <div
        class={styles.art}
        data-open={props.state === "hover" ? "" : undefined}
        data-removed={props.removed ? "" : undefined}
        onPointerOver={e => {
          arm();
          if (e.pointerType === "touch") return;
          if (!over) props.onIntent?.();
          over = true;
          light();
        }}
        onPointerOut={e => {
          over &&= inside(e);
          light();
        }}
        onFocusIn={e => {
          within = e.target instanceof Element && e.target.matches(":focus-visible");
          light();
        }}
        onFocusOut={e => {
          within &&= inside(e);
          light();
        }}
        onPointerDown={e => {
          finger = e.pointerType === "touch";
        }}
        onClick={tap}
      >
        {/* a picture in the gradient's place stands alone: no gradient shows under it as it comes */}
        <div
          class={styles.paint}
          style={{
            /* a blurred picture's edges go to the gradient, unless it stands on the list with no ground */
            background:
              props.picture && !props.peek && !(props.blur && !props.bare) ? undefined : art(),
            "--fx-blur":
              props.picture && props.blur ? `blur(${(props.blur * 100).toFixed(3)}cqw)` : undefined
          }}
          data-peek={props.picture && props.peek ? "" : undefined}
          data-own={props.own}
          role="img"
          aria-label={
            props.pictureLabel ??
            t(isSwatchStyle(props.style) ? msg("{name} swatches") : msg("{name} gradient"), {
              name: props.name
            })
          }
        >
          {/* called once, untracked: the picture follows its own props */}
          <Show when={props.picture}>{picture => untrack(() => picture()(active))}</Show>
          {/* the grain over whatever the picture is, the gradient or an effect */}
          <Show when={props.grain}>
            <span
              class={styles.grain}
              style={{
                "background-image": props.grain?.image,
                opacity: String(props.grain?.opacity ?? 0)
              }}
              aria-hidden="true"
            />
          </Show>
        </div>
        <Show
          when={!props.removed}
          fallback={
            <span class={styles.lead} data-kept="">
              {props.lead}
            </span>
          }
        >
          <Show
            when={!props.selectable}
            fallback={
              <span class={styles.pick} data-kept="">
                {pick(props)}
              </span>
            }
          >
            <span class={styles.lead}>
              <Button
                variant="art"
                icon
                size="sm"
                href={props.href}
                rel={props.rel}
                aria-label={t("Edit {name}", { name: props.name })}
                tip={t("Edit")}
                onClick={e => props.onOpen?.(e)}
              >
                <Icon name="edit" size={13} />
                {/* the link's words for whoever reads them, a crawler among them */}
                <span class={hidden.text}>{t("Edit {name}", { name: props.name })}</span>
              </Button>
              <Show when={armed() && props.similar}>
                {similar => (
                  <Button
                    variant="art"
                    icon
                    size="sm"
                    href={similar().href}
                    rel={similar().rel}
                    disabled={similar().disabled}
                    aria-label={t("Palettes like {name}", { name: props.name })}
                    tip={t("Similar palettes")}
                  >
                    <Icon name="search" size={13} />
                  </Button>
                )}
              </Show>
              {props.lead}
            </span>
            <span class={styles.pick} data-kept={props.selected ? "" : undefined}>
              {pick(props)}
              <Show when={props.selected}>{props.collect}</Show>
            </span>
            <Show when={armed() && (copies() || !fingers()) && props.tools}>
              <span class={styles.tools}>{props.tools?.()}</span>
            </Show>
          </Show>
        </Show>
      </div>
      {/* a removed palette's line fades with its picture and takes no press: Undo is the one thing left to do */}
      <div
        class={styles.meta}
        data-removed={props.removed ? "" : undefined}
        data-named={props.title || props.naming ? "" : undefined}
        inert={props.removed}
      >
        <span class={styles.when}>
          {/* words to read where there is more to say, as a title's are; who brought the palette stands in its place
              unseen until the card opens, so nothing moves as it shows */}
          <span
            class={styles.age}
            data-age={props.own ? "" : undefined}
            ref={tooltip(aside)}
            tabindex={aside() ? 0 : undefined}
          >
            {props.age}
            <Show when={untitled() && props.credit}>
              <span class={styles.by}>{` · ${props.credit}`}</span>
            </Show>
          </span>
          <Show
            when={props.naming}
            fallback={
              <Show when={props.title}>
                {/* words to read, which take the keyboard's focus: their tooltip says the age they stand over */}
                <span
                  class={styles.named}
                  data-title={props.own ? (props.description ?? "") : undefined}
                  dir="auto"
                  ref={tooltip(said)}
                  tabindex={0}
                >
                  {props.title}
                </span>
              </Show>
            }
          >
            <Show
              when={naming()}
              fallback={
                <button
                  ref={[el => (press = el), tooltip(said)]}
                  type="button"
                  class={styles.named}
                  data-empty={props.title ? undefined : ""}
                  dir={props.title ? "auto" : undefined}
                  aria-label={renameLabel()}
                  onClick={() => setNaming(true)}
                >
                  {props.title || t("Add a title")}
                </button>
              }
            >
              <span class={styles.field}>
                <BarRim />
                <input
                  ref={el => {
                    field = el;
                    // in the document once this turn of rendering ends
                    queueMicrotask(() => {
                      el.focus();
                      el.select();
                    });
                  }}
                  class={styles.input}
                  dir="auto"
                  value={props.title ?? ""}
                  maxlength={props.naming?.max}
                  placeholder={t("Add a title")}
                  aria-label={t("Palette title")}
                  enterkeyhint="done"
                  spellcheck="false"
                  onKeyDown={e => {
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    // the key ends here: its keypress would press the title the focus goes back to
                    e.preventDefault();
                    e.stopPropagation();
                    named(e.key === "Enter", true);
                  }}
                  onBlur={() => named(true, false)}
                />
              </span>
            </Show>
          </Show>
        </span>
        <span class={styles.judge}>
          <span class={styles.fit}>{props.fit}</span>
          <Like
            count={props.likes}
            liked={props.liked}
            onToggle={props.onLike}
            disabled={props.likeDisabled}
          />
        </span>
      </div>
    </article>
  );
}

/** The corner toggle: a plus to add, a check in ink once added. Its name says what a press does now, so no pressed
    state stands beside it. */
function pick(props: PaletteCardProps) {
  return (
    <Button
      variant={props.selected ? "primary" : "art"}
      icon
      size="sm"
      aria-label={t(props.selected ? msg("Remove from selection") : msg("Add to selection"))}
      tip={t(props.selected ? msg("Remove from selection") : msg("Add to selection"))}
      onClick={() => props.onSelect?.()}
    >
      <Icon name={props.selected ? "check" : "plus"} size={14} />
    </Button>
  );
}

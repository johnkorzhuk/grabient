import { EFFECT_KINDS, EFFECT_WORDS, EFFECTS } from "@grabient/engine/effect.ts";
import { PaletteCard } from "@grabient/ui/PaletteCard.tsx";
import { createSignal, untrack } from "solid-js";
import { cardTools, sampleName, sampleTitle } from "../../doc/cards.tsx";
import { Block, Rules, Section } from "../../doc/Section.tsx";
import { hexes, POPULAR, type Sample } from "../../samples.ts";
import styles from "./PaletteCards.module.css";

/* every effect a list plays, as a title's words name it: "the fluted glass, the blob, ... or the sandstone" */
const EFFECT_NAMES = (() => {
  const names = EFFECTS.map(kind => `the ${EFFECT_WORDS[kind]}`);
  return `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
})();
/* the effects that take steps of their own (EFFECT_KINDS' `steps`), each with its range: "the sandstone (8 to 40)" */
const STEPPED_NAMES = EFFECTS.flatMap(kind => {
  const range = EFFECT_KINDS[kind].steps;
  return range ? [`the ${EFFECT_WORDS[kind]} (${range.least} to ${range.most})`] : [];
}).join(" and ");

/* Three cards as a list draws them, each a palette from the gallery in its saved view: at rest, with its tools and its
   title as the pointer finds them, and liked and in the selection. The heart and the plus are live. */
function Card(props: {
  sample: Sample;
  age: string;
  title?: string;
  description?: string;
  credit?: string;
  hover?: boolean;
  liked?: boolean;
  selected?: boolean;
}) {
  const [liked, setLiked] = createSignal(untrack(() => !!props.liked));
  const [selected, setSelected] = createSignal(untrack(() => !!props.selected));
  /* the count without the reader's own like, which the heart adds back */
  const others = untrack(() => props.sample.likes - (props.liked ? 1 : 0));
  return (
    <PaletteCard
      seed={props.sample.seed}
      name={sampleName(props.sample)}
      stops={hexes(props.sample.seed, props.sample.steps)}
      style={props.sample.style}
      angle={props.sample.angle}
      href={`/${props.sample.seed}`}
      similar={{ href: `/palettes?q=${props.sample.seed}` }}
      age={props.age}
      title={props.title}
      called={props.title ? sampleTitle(props.sample) : undefined}
      description={props.description}
      credit={props.credit}
      likes={others + (liked() ? 1 : 0)}
      liked={liked()}
      state={props.hover ? "hover" : undefined}
      selected={selected()}
      onLike={() => setLiked(!liked())}
      onSelect={() => setSelected(!selected())}
      tools={cardTools}
    />
  );
}

export function PaletteCards() {
  return (
    <Section id="palette-card" summary="One palette in a list: the picture, its age and its heart.">
      <div class={styles.grid}>
        <figure class={styles.figure}>
          <Card sample={POPULAR[2]} age="12 days" credit="Grabient" />
        </figure>
        <figure class={styles.figure}>
          <Card
            sample={POPULAR[5]}
            age="3 months"
            title="Violet hour"
            description="Cobalt through magenta into a gold horizon."
            credit="ada"
            hover
          />
        </figure>
        <figure class={styles.figure}>
          <Card sample={POPULAR[4]} age="May 2025" liked selected />
        </figure>
      </div>
      <Block title="Rules">
        <Rules
          rules={[
            "One height at every width: a wider column makes a wider picture.",
            "Hover or focus in the picture fades in the tools; nothing moves and nothing is lit under it.",
            "Beside Edit, the magnifier searches for palettes like this one: in the reader's order and in the options they set for the list (style, steps, angle, size, page size), never the palette's own view. The editor has it in the same corner of its picture.",
            "A palette's title, where it has one, stands in its age's place under the pointer or focus; the owner of a collection writes one there.",
            "The title's tooltip says what the palette's colors call it in the reader's language and a person's own words for it, then, a step quieter, its age and who brought it: 12 days · Grabient.",
            "With no title, the age says who brought it after itself while the card is open, in the room it keeps unseen at rest.",
            "Who brought it: Grabient, where the site made the palette: its own collections or an admin's held it first, the gallery held it before anyone liked it, as it holds 2017's, or a script liked it first; an admin by their username, only where their own like brought it; else the first person to like it, only if they chose to show their username.",
            "On touch the tools wait for a tap on the picture, one card at a time, the copies among them.",
            `In a list that plays an effect (${EFFECT_NAMES}), each picture is the effect's still in its palette's own shape${STEPPED_NAMES ? `, ${STEPPED_NAMES} at the list's steps, as a gradient's style takes them` : ""}, moving while its card is lit; a style the Appearance menu previews shows over it, and the still stays under it.`,
            "Soft and grain finish every picture, a gradient's or an effect's: soft blurs a gradient along its line, its bands melting into one another, and blurs an effect over its palette's gradient, clipped to the card, all but the blob, whose frost softens it; grain lays one tile of fine specks over it, a speck a pixel, at the grain's share as its opacity. A list that draws every palette as saved draws each card's own, as its save kept them.",
            "An effect that takes a ground, the blob and the strings, takes the list's Background, one color for every card: the strings' none is their designed ground, each palette's darkest color made deeper, and their threads stand off a light ground as off a dark one. A picture that lets the list through, a blob with no ground or a ground with an alpha, stands on the list's own ground, its soft edges thinning to the list rather than to a gradient.",
            "An article named by its palette, so its Edit is that palette's Edit."
          ]}
        />
      </Block>
    </Section>
  );
}

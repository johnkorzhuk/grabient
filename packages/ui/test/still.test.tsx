import { renderToString } from "@solidjs/web";
import { type Element, NoHydration } from "solid-js";
import { describe, expect, test } from "vitest";
import { Fit, type FitVote } from "../src/Fit.tsx";
import { stillCard } from "../src/PaletteCard.still.ts";
import { PaletteCard, type PaletteCardProps } from "../src/PaletteCard.tsx";
import { StillContext } from "../src/still.ts";

/* A still card writes its markup itself on the server (src/still.ts). It must be the component's to the byte, whatever
   the card says, or the page changes as the reader first moves and the components draw it. */

const drawn = (view: () => Element, still: boolean) =>
  renderToString(() => (
    <NoHydration>
      <StillContext value={still}>{view()}</StillContext>
    </NoHydration>
  ));

const card: PaletteCardProps = {
  seed: "kS7Q8Yy5S_SChv0",
  name: `Navy & "blue" <b>`,
  stops: ["#112244", "#335599", "#aabbee"],
  style: "linearGradient",
  angle: 90,
  href: "/kS7Q8Yy5S_SChv0?steps=3&angle=45",
  age: "3 days",
  likes: 12
};
const changes: Record<string, Partial<PaletteCardProps>> = {
  plain: {},
  "said on its picture as its list holds it": { own: "kS7Q8Yy5S_SChv0 linearGradient 3 45" },
  "with a title and what its list holds": {
    own: "kS7Q8Yy5S_SChv0 linearGradient 3 45",
    title: `Vice "City"`,
    description: `A "night" <b>`
  },
  "with a title alone and what its list holds": { own: "k linearGradient 3 45", title: "Vice" },
  "as bands, one like, a link no index follows": {
    style: "radialSwatches",
    likes: 1,
    rel: "nofollow"
  },
  "with a title and what is said of it": {
    title: `Vice "City" & <co>`,
    called: "Navy and blue",
    description: "A <night>",
    credit: "Ann & Co"
  },
  "described and credited with no title": { description: "Said", credit: "Ann <b>" },
  "soft and grained": {
    stops: ["#112244", "#22417a", "#335599", "#6f84c4", "#aabbee"],
    at: [0, 0.21, 0.5, 0.79, 1],
    grain: { image: 'url("/grain/8f2c/100.png")', opacity: 0.35 }
  },
  "grained alone, at full strength": {
    style: "angularSwatches",
    grain: { image: 'url("/grain/8f2c/100.png")', opacity: 1 }
  },
  "with a soft its gradient takes no part in": { blur: 0.02, bare: true, peek: true },
  "with an effect's picture": {
    picture: () => <span>glass</span>,
    pictureLabel: `Navy & "blue" <b>, Fluted glass`,
    grain: { image: 'url("/grain/8f2c/100.png")', opacity: 0.2 }
  },
  "with an effect's picture blurred over its gradient": {
    picture: () => <span>silk</span>,
    blur: 0.0123
  },
  "with an effect's picture that lets the list through": {
    picture: () => <span>blob</span>,
    blur: 0.0123,
    bare: true
  },
  "with no age and no likes": { age: "", likes: 0 },
  "liked before its count came": { liked: true, likes: 0 },
  "with its like waiting": { likeDisabled: true, liked: false },
  "with presses beside Edit": { lead: <button type="button">Remove</button> },
  "in the selection": { selected: true },
  removed: { removed: true, lead: <button type="button">Undo</button> },
  "named by its owner": { naming: { max: 80, onName: () => {} }, title: "Mine" }
};

describe("a still card", () => {
  for (const [what, change] of Object.entries(changes))
    test(what, () => {
      const view = () => (
        <PaletteCard
          {...card}
          {...change}
          fit={<Fit query={`a "red" & <b>`} />}
          similar={{ href: "/palettes?q=k" }}
        />
      );
      expect(drawn(view, true)).toBe(drawn(view, false));
      expect(drawn(view, true)).toContain("<article");
    });

  test("writes itself whatever finish its gradient has, and leaves a picture of an effect's to the component", () => {
    const writes = (what: string) => {
      let own: Element | null = null;
      drawn(() => (own = stillCard({ ...card, ...changes[what] })), true);
      return own !== null;
    };
    for (const what of ["plain", "soft and grained", "grained alone, at full strength"])
      expect([what, writes(what)]).toEqual([what, true]);
    for (const what of Object.keys(changes).filter(name => name.startsWith("with an effect's")))
      expect([what, writes(what)]).toEqual([what, false]);
  });

  test("its thumbs, however the vote stands", () => {
    for (const value of [undefined, null, "up", "down"] as (FitVote | null | undefined)[])
      for (const admin of [false, true])
        for (const disabled of [false, true])
          for (const on of [{ query: `"q" & <b>` }, { collection: "Sunset & <sea>" }, {}]) {
            const view = () => <Fit value={value} admin={admin} disabled={disabled} {...on} />;
            expect(drawn(view, true)).toBe(drawn(view, false));
          }
  });
});

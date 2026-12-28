import { kinView } from "@grabient/engine/kin.ts";
import { colorFacts, namedColor } from "@grabient/engine/named-colors.ts";
import { viewSearch } from "@grabient/engine/view.ts";

/** The one color a collection is about, by its address: its name and codes, and `related`, its shades and the colors
    that go with it, each with the seed of the palette they make. The one place that works them out: a collection's page
    is given them with the collection, and its files and an agent's answer say the same. Null for any other collection,
    which loads none of the math. */
export async function collectionColor(slug: string) {
  const facts = colorFacts(namedColor(slug));
  if (!facts) return null;
  const { colorKin } = await import("@grabient/engine/color-kin.ts");
  return { ...facts, related: colorKin(facts.hex) };
}
export type CollectionColor = NonNullable<Awaited<ReturnType<typeof collectionColor>>>;

/** The same as a file and an agent's answer give it, each palette of its kin by its address. */
export async function collectionColorAt(slug: string, origin: string) {
  const color = await collectionColor(slug);
  return (
    color && {
      ...color,
      related: color.related.map(({ kind, colors, seed }) => ({
        kind,
        colors,
        url: `${origin.replace(/\/$/, "")}/${seed}${viewSearch(kinView(colors.length))}`
      }))
    }
  );
}
export type ColorAnswer = NonNullable<Awaited<ReturnType<typeof collectionColorAt>>>;

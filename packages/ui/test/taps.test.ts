import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSync } from "vite";
import { expect, test } from "vitest";

/* An iPhone sends a tap's click only to what listens for one itself (src/pointer.ts `tappable`), and no other browser
   says so: a plain element given an onClick works everywhere the site is made and tested, and not there. */
const root = join(import.meta.dirname, "../../..");
const SOURCES = ["packages/ui/src", "apps/web/src"];
/** What every browser takes a tap on as it is. */
const PRESSES = new Set([
  "a",
  "button",
  "input",
  "label",
  "option",
  "select",
  "summary",
  "textarea"
]);
/** Elements that hear the clicks of the presses within them, and none of their own. */
const HOLDERS = ["apps/web/src/features/collections/Colors.tsx <ol>"];

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}
function* nodes(value: unknown): Generator<Node> {
  if (Array.isArray(value)) for (const item of value) yield* nodes(item);
  else if (value && typeof value === "object") {
    if (typeof (value as Node).type === "string") yield value as Node;
    for (const child of Object.values(value)) yield* nodes(child);
  }
}
const nameOf = (node: Node) => (node.name as { name?: unknown }).name;

test("a plain element that waits for a click takes a finger's tap on an iPhone too", () => {
  const deaf: string[] = [];
  let heard = 0;
  for (const source of SOURCES)
    for (const file of readdirSync(join(root, source), { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".tsx") || file.endsWith(".test.tsx")) continue;
      const code = readFileSync(join(root, source, file), "utf8");
      if (!code.includes("onClick")) continue;
      for (const tag of nodes(parseSync(file, code).program)) {
        if (tag.type !== "JSXOpeningElement") continue;
        const name = nameOf(tag);
        if (typeof name !== "string" || !/^[a-z]/.test(name) || PRESSES.has(name)) continue;
        const given = new Map(
          (tag.attributes as Node[])
            .filter(({ type }) => type === "JSXAttribute")
            .map(attribute => [nameOf(attribute), code.slice(attribute.start, attribute.end)])
        );
        // a focusable element takes a tap as a control does
        if (!given.has("onClick") || given.has("tabindex")) continue;
        const said = `${source}/${file} <${name}>`;
        if (given.get("ref")?.includes("tappable")) heard++;
        else if (!HOLDERS.includes(said)) deaf.push(said);
      }
    }
  expect(deaf).toEqual([]);
  // the walk itself: a card's picture, the editor's picture and the reader's own picture in a search
  expect(heard).toBeGreaterThanOrEqual(3);
});

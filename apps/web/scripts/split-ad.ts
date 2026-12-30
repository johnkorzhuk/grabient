/* Splits the list ad's moving drawing into the layers the page plays (features/list/AdScene.tsx).
     node scripts/split-ad.ts
   The drawing (features/list/pixeleye/scene.svg, as its maker drew it) plays its ten seconds by its own stylesheet,
   and a browser draws such a picture anew for every frame, on the page's own thread. Each layer written here is a
   still picture holding one part of it, laid out as the drawing lays it out, so the browser's compositor plays the
   scene by moving and fading them. A small part's picture is cut to its box (pixeleye/boxes.ts), since each layer that
   moves keeps its pixels in memory; what crosses the card is the card's whole box. What changes color between day and
   sunset is there twice, the sunset's fading in over the day's. A new drawing is split again; a part it renames stops
   the run, and its boxes are measured again. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PARTS, type Part } from "../src/features/list/pixeleye/boxes.ts";

const dir = join(import.meta.dirname, "../src/features/list/pixeleye");
const scene = readFileSync(join(dir, "scene.svg"), "utf8");

const cut = (from: string, to: string, at = 0): string => {
  const start = scene.indexOf(from, at);
  const end = scene.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`The drawing has no ${from}`);
  return scene.slice(start, end + to.length);
};
/** The element that begins with `open`, with everything in it. */
const part = (open: string): string => {
  const start = scene.indexOf(open);
  if (start < 0) throw new Error(`The drawing has no ${open}`);
  const name = /^<(\w+)/.exec(open)![1];
  const tags = new RegExp(`<${name}\\b[^>]*?(/?)>|</${name}>`, "g");
  tags.lastIndex = start;
  let depth = 0;
  for (let tag = tags.exec(scene); tag; tag = tags.exec(scene)) {
    if (tag[0].startsWith("</")) depth--;
    else if (!tag[1]) depth++;
    if (depth === 0) return scene.slice(start, tags.lastIndex);
  }
  throw new Error(`${open} never ends`);
};

/* the sunset's color of each part whose color changes, by its class */
const sunset = new Map<string, string>();
for (const [, tone, color] of scene.matchAll(
  /@keyframes t-(\w+)\{0%,24%,95%,100%\{fill:#\w+\}48%,68%\{fill:(#\w+)\}\}/g
))
  sunset.set(`tone-${tone}`, color);
const day = (svg: string) => svg.replace(/ class="tone-\w+"/g, "");
const dusk = (svg: string) =>
  svg
    .replace(/<(\w+)([^>]*?) class="(tone-\w+)"([^>]*)>/g, (_, tag, before, tone, after) => {
      const color = sunset.get(tone);
      if (!color) throw new Error(`The drawing never changes ${tone}`);
      const rest = `${before}${after}`.replace(/ fill="[^"]*"/, "");
      return `<${tag} fill="${color}"${rest.replace(/\/$/, "")}${after.endsWith("/") ? "/" : ""}>`;
    })
    .replace(/<(\w+) class="(tone-\w+)"/g, (_, tag, tone) => `<${tag} fill="${sunset.get(tone)}"`);
const colored = (svg: string, at: "day" | "dusk") => (at === "day" ? day(svg) : dusk(svg));

const save = (name: string, svg: string) => {
  const small = svg.replace(/>\s+</g, "><").replace(/\s{2,}/g, " ");
  writeFileSync(join(dir, `${name}.svg`), small);
  console.log(name.padEnd(12), small.length);
};
/** A picture of the card's whole box, laid out by its shape as the drawing is. */
const write = (name: string, body: string, head = "") =>
  save(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%">` +
      `${head}${body}</svg>\n`
  );
/** A part cut to its box, in its frame's units. It fills the box: the sky's plane stretches, and a box of a few pixels
    that a browser rounds to whole ones is drawn whole. */
const sprite = (part: Part, body: string, name: string = part, more = "") => {
  const { frame, box } = PARTS[part];
  const crisp = frame === "logo" ? "" : ' shape-rendering="crispEdges"';
  save(
    name,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(" ")}" preserveAspectRatio="none"${crisp}${more}>${body}</svg>\n`
  );
};
/** What an element holds. */
const inside = (svg: string) => svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</"));
const gradient = (id: string) =>
  `<defs>${cut(`Gradient id="${id}"`, "Gradient>").replace(/^/, id === "halo" ? "<radial" : "<linear")}</defs>`;
const fill = (id: string) => `<rect width="100%" height="100%" fill="url(#${id})"/>`;

write("sky", fill("sky"), gradient("sky"));
write("dawn", fill("dawn"), gradient("dawn"));
write("dusk", fill("dusk") + fill("halo"), gradient("dusk") + gradient("halo"));
sprite("sun", inside(part('<svg class="sunplane"')).replace(' class="sun"', ""));

/* a cloud stands where it stands at its leftmost, and moves right from there */
for (const [n, left] of [
  [1, 3],
  [2, 2],
  [3, -9]
] as const) {
  const cloud = /transform="([^"]+)"/.exec(part(`<g class="cloud${n}">`))![1];
  for (const at of ["day", "dusk"] as const)
    sprite(
      `cloud${n}`,
      `<g transform="translate(${left} 0) ${cloud}">${colored(part('<g id="cloud">'), at).replace(' id="cloud"', "")}</g>`,
      `cloud${n}-${at}`
    );
}
const birds = part('<g class="birds">');
const bodies = birds.replace(/<path class="wing[^>]*>/g, "").replace(' class="birds"', "");
const flap = (which: string) => {
  const wing = birds.indexOf(`<path class="${which}"`);
  const home = birds.lastIndexOf("<g transform", wing);
  return `${birds.slice(home, birds.indexOf(">", home) + 1)}${birds.slice(wing, birds.indexOf(">", wing) + 1).replace(/ class="[^"]*"/, "")}</g>`;
};
const birdDay = /class="tone-bird" fill="([^"]+)"/.exec(scene)![1];
for (const [at, color] of [
  ["day", birdDay],
  ["dusk", sunset.get("tone-bird")]
] as const) {
  const wears = ` fill="${color}"`;
  sprite("birds", bodies, `birds-${at}`, wears);
  sprite("wing1", flap("wing "), `wing1-${at}`, wears);
  sprite("wing2", flap("wing two"), `wing2-${at}`, wears);
}

const land = part('<svg width="100%" y="30%"');
const computer = part('<svg x="51.5%"');
const steams = [...computer.matchAll(/<g transform="[^"]*"><g class="steam[^"]*">.*?<\/g><\/g>/g)];
const cursor = /<path class="cursor"[^>]*>/.exec(computer)![0];
const still = steams.reduce((svg, [steam]) => svg.replace(steam, ""), computer.replace(cursor, ""));
for (const at of ["day", "dusk"] as const) write(`front-${at}`, colored(land + still, at));
sprite("cursor", cursor.replace(' class="cursor"', ""));
sprite("steam1", steams[0]![0].replace(/ class="[^"]*"/, ""));
sprite("steam2", steams[1]![0].replace(/ class="[^"]*"/, ""));

const logo = part('<svg x="5.5%" y="7.7%"');
const ink = / fill="[^"]*"/.exec(logo)![0];
const eye = part('<g class="pe-eye">');
const pupil = part('<g class="pe-pupil">');
const open = inside(part('<g class="pe-open">'));
const at = open.indexOf(pupil);
sprite("eye", open.slice(0, at), "eye", ink);
sprite("iris", inside(pupil), "iris", ink);
sprite("lids", open.slice(at + pupil.length), "lids", ink);
sprite(
  "shut",
  part('<path class="pe-shut"').replace(/ class="pe-shut" opacity="0"/, ""),
  "shut",
  ink
);
const press = part('<svg x="5.5%" y="71%"');
const arrow = part('<path class="arrow"');
const titles = [...scene.matchAll(/<path id="(?:title|wide)\d"[^>]*>/g)].map(([path]) => path);
write(
  "words",
  logo.replace(eye, "") +
    part('<svg class="normal"') +
    part('<svg class="wide"') +
    part('<svg x="5.5%" y="60%"') +
    press.replace(/<g transform="[^"]*"><path class="arrow"[^>]*><\/g>/, ""),
  `<style>${cut(".wide{display:none}", "}}")}</style><defs>${titles.join("")}</defs>`
);
sprite(
  "arrow",
  `${/<g transform="[^"]*">(?=<path class="arrow")/.exec(press)![0]}${arrow.replace(' class="arrow"', "")}</g>`,
  "arrow",
  ' fill="#fff"'
);

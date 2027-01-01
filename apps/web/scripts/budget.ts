/* The build's size budgets: what a reader's phone downloads before a page can run, and what the Worker loads. Read
   from a build's output, staging's or production's; ci:build and deploy:production run it after their build, so a
   deploy over budget stops before it deploys. Prints every figure beside its budget and exits 1 when one is over, or
   when the site's ceilings no longer load on demand.
     node scripts/budget.ts [output folder, .cloudflare/output by default]
   Each budget is the trimmed figure and about 5% more, so a real regression fails and a small change does not. A
   change that needs more raises its budget here, in the same commit, saying why. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

type Chunk = {
  file: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  assets?: string[];
  src?: string;
};
type Manifest = Record<string, Chunk>;

const KB = 1000;
const KIB = 1024;

/** Each page's start: the client's entry, the chunk its route's component is split into, and what the page asks for
    as it starts with no input, each with every chunk its static imports reach. Modules are named as the manifest keys
    them. */
const PAGES: Record<string, { route: string; also?: string[]; budget: number }> = {
  /* the silk and the rosette as effects (2 Nov 2026), which every page's start carries as names and settings alone
     (engine/effect.ts's kinds, the menu's tiles and labels; their drawing, stills and players load as one shows), took
     it from 284.6 to 285.0 */
  /* soft and grain over every gradient style (2 Nov 2026): the Appearance menu's two fields, the view's two parts in
     every address the lists, the editor and the tab write, and the pictures that lay the grain's tile and place a
     soft view's stops (lib/picture.ts); the blur itself (engine/soft.ts, 1.8 KB), the grain's files and what a copy
     carries load as a soft view or a copy asks for them, took it from 285.5 to 287.3 */
  /* the color reader (engine/written-color.ts, 3 Nov 2026): rgb(), hsl(), oklch() and every other form CSS writes a
     color in, read wherever search reads hex codes, a page's title among them, so the page and the Worker read a
     search alike, took it from 287.7 to 290.1. Round 2's effects (3 Nov 2026: a list's effect previews, the phone's
     Appearance menu, saved looks) took it to 291.0, and an open tooltip following its text (Tooltip.tsx, the MP4's
     percent as it is made) just past it */
  /* the dimple (10 Nov 2026, John: "get this shader in staging"), as every page: its kind, what moves each effect
     (engine/effect.ts EFFECT_KINDS' motion: its loop, or the pointer alone), its facts and its names, 0.08 KB of the
     start every page shares, took it from 291.9 to 291.996, four bytes under */
  /* the aurora (11 Nov 2026, John: "get this in staging"): its kind, its facts and its names, as every effect's, and
     the reader and writer of its range's path (engine/aurora-path.ts, 1.1 KB gzipped alone), which every address
     and every kept look is read through, so that a path has one spelling wherever a look is kept (John, 10 Nov
     2026: "the idea was for LLMs to be able to create thieir custom path"), took it from 292.3 to 293.4; its model,
     its drawing, its stills, its player and the menu's Path field load as one shows. It is the most an effect has
     put on every page's start: the reader could load with the first address that names a path, a look keeping a
     path as written until then, which would give about 1 KB back on every page */
  /* a list's card laying the server's picture of its still in the vector still's place once it has come
     (editor/FxArt.tsx, engine/fx-picture.ts fxPictureOf, 14 Nov 2026: John of the aurora's cards, "why does the
     preview look blurrier than it actually is when hovered?", then "The idea a user using the effect would get a
     vector to load first") took it from 293.9 to 294.0, a few bytes past */
  /* the ad in a palette list's first cell (features/list/ListAd.tsx, 27 Nov 2026, John: "above is an ad i want in the
     first spot of any pallete list item ... also the eyeball in the vector follows the cursor"): its link and its
     line, the pixel eye drawn live over the drawing and the pointer it follows, 1.9 KB gzipped alone, took it from
     294.4 to 296.5; the drawing itself is two pictures the page asks for as it draws them (39 KB, 12.5 gzipped, kept a
     year as every asset is) */
  /* the ad's new drawing (16 Dec 2026) is one picture that moves by its own stylesheet (52 KB, 17.6 gzipped, and its
     still twin under less motion); the logo's eye is drawn live over it while the pointer is on the card and follows
     it as the old drawing's did (John, 16 Dec 2026: "it doesnt follow the cursir like it used to fix that", "just the
     eye in the top left does that"), so the budgets stay where they were */
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
     waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
     it from 296.67 to 298.89 */
  /* the MCP page's description in search results (lib/page-meta.ts, which every page's start carries), reworded to
     say the server searches and makes palettes with no sign-in (18 Dec 2026), is 0.014 KB more gzipped though a
     character shorter, its words being new to the start, and the new names of the two chunks whose words changed
     with it (the page's and the settings') are the rest: from 298.96 to 299.02 */
  /* a color's code exact in every format and shown in the reader's own from the first paint (engine/css.ts colorCode,
     lib/color-format.ts, ui/ColorCodes.tsx, 28 Dec 2026), 0.02 to 0.1 KB of the start every page shares, by the build,
     took it from 299.02 to 299.11 */
  /* the lists and the collections as the server draws them, each page its own document (30 Dec 2026:
     features/reading/): what a page starts with is the frame and what answers on it as it stands, and its components,
     what names a palette and the editor's own come as a reader reaches for them. It took this one from 299.0 to 201.5 */
  /* a list that goes on in grids the browser passes over once a reader is past them (features/reading/feed.ts), and the
     data read in a page's place ending when the page's own read would have (lib/query.ts, which every page's start
     carries), 0.03 to 0.2 KB by the page, took it from 203.0 to 203.1 on 30 Dec 2026; what a reader looks at kept as a
     phone turns over, and a late answer let go once its reader has moved on (features/reading/feed.ts,
     search/asked.ts), 0.4 KB, to 203.5 the same night */
  /* the gradient generator, 31 Dec 2026: its route, its link at the foot of every page and the names that lead to it are
     half a KB of the start every page shares, which took this one from 203.7 to 204.2 and each below by as much */
  /* an audit on every kind of device (1 Jan 2027), 0.9 KB: a tab's answer to its press (app/navigation.ts), the depth of
     a page noted as it is hidden, which a tab a phone let go comes back to (features/reading/depth.ts), and what a
     panel over the page does with the tap that puts it away, with a second tap in its place and with Back
     (ui/dismiss.ts). It took this one from 204.5 to 205.5, and a palette's, with what its own page mends, by 1.3 */
  "/": { route: "src/routes/index.tsx", budget: 205.6 },
  /* the same took it from 288.9 to 290.7; soft and grain over the effects (their pictures blurred over the gradient,
     the menu's fields beside an effect's, the summary naming them) and the editor's glass after a move (e3636f12) to
     291.2 on 3 Nov 2026 */
  /* the color reader, as "/", took it from 291.2 to 293.5 on 3 Nov 2026 */
  /* it stood at 294.1 at the effects' finished SVG (d5cdb607, 3 Nov 2026), and papercut as an effect (its name and
     settings, as every page, and a card's strip offering the copies and links of the kind it plays) took it to 294.2 */
  /* the sandstone's steps (8 Nov 2026, John: "what if we moved the density to steps"): which effects take the view's
     steps and their range (engine/effect.ts EFFECT_KINDS, from kit/gen/kind-steps.ts), an effect's look's steps read
     from its address and written back (parseEffect, effectSteps, effectLookParts), its still's name naming them, and a
     list's summary and history taking a change of them (features/list/ListAppearance.tsx, appearance.ts viewSince),
     took it past 295 to 295.16; the Steps field itself loads with the effect's fields (editor/GlassControls.tsx) */
  /* the aurora, as "/", and a list's address and history keeping its path (features/list/appearance.ts), took it
     from 295.7 to 296.9 on 11 Nov 2026 */
  /* the ad, as "/", took it from 297.8 to 300.0 on 27 Nov 2026 */
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
     waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
     it from 300.14 to 302.36 */
  /* a color's code exact in every format and shown in the reader's own from the first paint (engine/css.ts colorCode,
     lib/color-format.ts, ui/ColorCodes.tsx, 28 Dec 2026), 0.02 to 0.1 KB of the start every page shares, by the build,
     took it from 302.49 to 302.57 */
  /* its page as the server draws it, as "/", took it from 302.6 to 201.5 on 30 Dec 2026 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "/palettes": { route: "src/routes/palettes/{-$order}.{-$frame}.tsx", budget: 205.6 },
  /* the list window's answer to a first move and its reach (ui/window.ts), 0.3 KB on every list's start, took this one
     to 285.3 on 2 Nov 2026, with the glass and the blob already in it */
  /* the silk and the rosette as effects (their names and settings, as every page) took it from 285.4 to 286.0 on
     2 Nov 2026 */
  /* soft and grain, as "/", took it from 286.3 to 288.1 on 2 Nov 2026 */
  /* the color reader, as "/", took it from 288.6 to 290.9 on 3 Nov 2026 */
  /* the field effects (8 Nov 2026: the sandstone, and the zen garden, which left on 10 Nov): their kinds, the facts
     they share and their names (engine/kit/kinds.ts, names.ts), which every page's start carries, as engine/effect.ts
     reads them; their definitions, drawing and players load as one shows. It stood at 292.0 with the strings, at the
     budget, and with them and the sandstone's steps at 292.6; on 10 Nov 2026 at 292.8, with the zen garden's kind and
     names and without them */
  /* the dimple's zoom in its shape's place (10 Nov 2026, John: "lets repalce shape with a zoom option for this
     style"): which effects take a zoom and its range (engine/effect.ts EFFECT_KINDS), an effect's look's zoom read from
     its address and written back (parseEffect, effectZoom, effectLookParts), its still's name naming it, the button's
     summary saying it and a list's address and history keeping it (features/list/appearance.ts), 0.18 KB of the start
     every page shares, took it from 292.874 to 293.056, by the build; the Zoom field itself loads with the effect's
     fields (editor/GlassControls.tsx). Its roam (11 Nov 2026, John: "a toggle for making this style do a subtle
     animation as if the cursor was roaming around"): `roam` read from an address and written back, which effects
     roam and which Figma's timeline plays as they play (engine/effect.ts canRoam, loops, pastesToFigma), the button's
     summary saying it and a list's address keeping it, 0.1 KB, took it to 293.159; the switch, the roam's path and
     its Figma layers load with the effect's fields, its player and the press that copies them */
  /* the aurora, as /palettes, took it from 293.2 to 294.3 on 11 Nov 2026 */
  /* the press drawn before the page it asks for is begun (app/after-press.ts, 17 Nov 2026, for the phones' Core Web
     Vitals), 0.15 KB of the start every page shares, took it from 295.0 to 295.1 */
  /* the ad in the first collection's first cell (27 Nov 2026, John: "just include it as the first item in the first
     colleciton"), as "/", took it from 295.4 to 297.1 */
  /* the Appearance menu's press answered before its effect tiles' pictures (ui/drawn.ts, 5 Dec 2026), 0.12 to 0.14
     KB of the start every page shares, took it from 297.38 to 297.52 */
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
     waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
     it from 297.51 to 299.74 */
  /* its page as the server draws it, as "/", took it from 299.8 to 201.5 on 30 Dec 2026 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "/collections": { route: "src/routes/collections/{-$order}.{-$frame}.tsx", budget: 205.6 },
  /* a collection's own code loads apart from its address's route, which a palette's page shares, and its document
     names it, so the browser has it before it hydrates: it is counted here (31 Oct 2026). Its cards playing the look
     each palette was saved in, an effect and its settings (features/list/appearance.ts's lookEffect and cardPlays,
     ItemCard's look), took it from 280.0 to 280.1 on 2 Nov 2026 */
  /* the page asking for the count of the palettes on screen (features/palette-use/seen.ts, 28 Dec 2026) took it just
     past 296.9 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "a collection": {
    route: "src/routes/$id/index.tsx",
    /* soft and grain, as "/", took it from 280.9 to 282.7 on 2 Nov 2026, and over the effects (as /palettes) to 283.2
       on 3 Nov 2026 */
    /* the color reader, as "/", took it from 283.2 to 285.5 on 3 Nov 2026 */
    /* it stood at 286.1 at the effects' finished SVG (d5cdb607, 3 Nov 2026), and papercut, as /palettes, took it to
       286.2 */
    /* the sandstone's steps, as /palettes (8 Nov 2026), took it past 287 to 287.18 */
    /* the aurora, as /palettes, took it from 287.8 to 288.9 on 11 Nov 2026 */
    /* the list of every palette's hex codes under a public collection's cards (features/collections/HexCodes.tsx:
       its rows, the press that copies a code and says so over it, the arrows that walk the codes and the one Tab
       stop they keep), with the words a title says a style and a collection's codes by (engine/name.ts's titleWords,
       lib/page-meta.ts), took it from 289.1 to 290.4 on 12 Nov 2026: the codes are the page's words for a search of
       a theme's colors, which the cards alone drew */
    /* a one-color collection's shades and matching colors (engine/color-kin.ts and its rows in CollectionPage.tsx), a
       pilot on staging for John to look at, took it from 290.9 to 291.4 on 22 Nov 2026: if it stays, its code goes
       to a chunk of its own, loaded by the pages of one color alone */
    /* the ad in its cards' first cell, as "/", took it from 291.5 to 293.5 on 27 Nov 2026 */
    /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
       waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
       it from 293.75 to 295.97 */
    /* the lower part of its page made anew (28 Dec 2026, John: "feels sloppily done ... perhaps we should add a toggle
       here or read the global color user options so the user can see and copy the different color formats"): the
       Color format control, the strips' presses and arrows and every code written in another format as they stand
       (features/collections/Foot.tsx, Colors.tsx, strips.ts) took it from 296.09 to 296.81. The shades' and matching
       colors' math left it, being the server's now (server/collections/color.ts) and loaded only where no public read
       brings them, and what draws a list anew loads once the page is idle (strips-draw.ts) */
    /* its page as the server draws it, as "/", took it from 296.8 to 202.0 on 30 Dec 2026: its own code is no more a
       part of its start, nor counted with it */
    budget: 206.1
  },
  /* the editor's code is asked for as the page starts, while the static page holds its place, and its sheet's with it
     beside the page or once the first screen stands on a phone. The effects (the fluted glass and the blob as styles:
     their settings in the address, the menu's tiles, the header's still) took it from 347.8 KB to 351.7 on 30 Oct
     2026; their drawing, players and fields load when the menu opens or an effect plays. The sheet's cards drawing the
     effect the page plays, and its band of effects while a gradient shows, took it to 355.2 on 31 Oct 2026: what is
     here is the cards' picture slot and the sheet's switches, the pictures load as the sheet needs them. The band gave
     way to the row that leads to the palette's examples (/{seed}/examples), whose route and head took it to 356.1. It
     stood at 357.0 on 31 Oct 2026 when a collection's page left it, which the route asks for with a collection's data
     (features/collections/CollectionRoute.tsx and all only it reaches: Add to collection's lists, curation, tags):
     325.5; then the selection's export screen, asked for as the selection is about to open (selection/ExportScreen.tsx:
     the column and the preview, their grid, the copies and the zip): 320.0, the budget 3 KB over it */
  /* it stood at 323.0 on 2 Nov 2026 once the saved look was in it, and the silk's and the rosette's layers made one a
     kind, so none reads a kind its condition no longer holds (the editor fell to its static page as a tile under the
     pointer turned the picture), took it a few hundredths past */
  /* the first screen, which the server draws and the browser takes up in place, and nothing that follows it (30 Dec
     2026: features/editor/Editor.tsx): 278.0 KB, where the editor alone, without its sheet, stood at 297.6 the day
     before */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "a palette": {
    route: "src/routes/$id/index.tsx",
    also: ["src/features/editor/Editor.tsx"],
    /* the generator's page is worded where a palette's is (lib/page-meta.ts), and what a strip's presses do is a module
       both pages load (features/editor/takes.ts): from 280.2 to 281.6 */
    /* the picture's foot on a touch screen, with the way into the selection in it (1 Jan 2027), took it to 282.0 */
    budget: 283.8
  },
  /* and once it stands, each in its turn: the side's rows and the rail, the sheet, and what makes the copies and the
     files, which was counted with the page while it started with all of them. The editor and its sheet alone took
     337.6, and 344.7 now that each is a chunk of its own, with the names of its colors and the palettes like it */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "a palette, its parts in": {
    route: "src/routes/$id/index.tsx",
    also: [
      "src/features/editor/Editor.tsx",
      "src/features/editor/Side.tsx",
      "src/features/editor/Sheet.tsx",
      "src/features/editor/formats.ts"
    ],
    /* soft and grain (as "/", and the editor's own: its view's two parts, the stage's and the corner's pictures, the
       code pane's and the copies' blurred stops and elided tile) took it from 323.1 to 326.0 on 2 Nov 2026 */
    /* the color reader, as "/", took it from 326.7 to 329.0 on 3 Nov 2026 */
    /* it stood at 330.3 once the effects' soft and grain, papercut and the shaders' finish were merged (sg/int at
       3e00c5e0, 3 Nov 2026), and the effects' pictures soft and grained (sg/files: the copies' PNG of an effect, its
       SVG drawn by the browser) took it to 330.4 */
    /* the editor's MP4 (3 Nov 2026): the stage's Download MP4 and Copy MP4 link chips, their lists and who the server
       draws a clip for (editor/formats.ts), the clip's address, the press that starts and stops its making, and the
       strip's chip while a download is made (ui/FormatStrip.tsx), took it from 330.4 to 331.0 to 331.1, by the build;
       the making, its worker, the module that draws (engine/video/video.wasm) and the chip's ring (ui/MakingIcon.tsx)
       come with the first press; the code pane's rows for Shadertoy's tabs took it to 332.1 (3 Nov 2026), gone again
       with the Shadertoy spelling (John, 3 Nov 2026: "i think we drop shadertoy this is too much") */
    /* the ad before the sheet's similar palettes, as "/", took it from 332.6 to 334.7 on 27 Nov 2026 */
    /* the function that chooses what a color's code says after a copy (ui/ColorCodes.tsx), 0.03 KB of the start every
       page shares, took it from 334.95 to 335.003 on 5 Dec 2026 */
    /* the Appearance menu's press answered before its effect tiles' pictures (ui/drawn.ts, 5 Dec 2026), 0.12 to 0.14
       KB of the start every page shares, took it from 335.00 to 335.13 */
    /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
       waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
       it from 335.12 to 337.35 */
    /* a color's exact codes, as "/", took it from 337.46 to 337.52 to 337.58, by the build, on 28 Dec 2026 */
    /* the copies on a card a finger opened (ui/PaletteCard.tsx, 30 Dec 2026), which the sheet's cards are, took it from
       357.34 to 357.51 */
    /* a plot's dot taken by a finger that rests on it, and passed by one that scrolls (ui/Plot.tsx, 31 Dec 2026), took
       it to 359.3 */
    /* the color field and the CSS of the code pane are the generator's too, each a file of its own, which is written less
       tightly alone (features/editor/css-source.ts, ui/HexField.tsx), and a color is taken as a stylesheet writes it, by
       name or in rgb() (ui/written.ts): to 362.5 */
    budget: 364.7
  },
  /* a palette's examples (/{seed}/examples), a page of its own since 31 Oct 2026: six sections, its code split from
     the editor's, 282.3 KB as it starts; counted with the pages, its route no longer the largest chunk a press loads.
     Each section turned by swipe, press or key (5e406210) took it to 286.7 on 1 Nov 2026, and the lists' Appearance
     fields made smooth (the water reading its boxes only as they can move, the menu's settings one object), which
     every page's start carries, to 287.1; the silk and the rosette as effects took it from 287.8 to 290.0 on 2 Nov
     2026: their names and settings, and the cards' picture (editor/EffectArt.tsx, which this page's cards and headline
     draw with) holding their still's holder (FxArt.tsx), which a list's server-drawn cards need at hydration, their
     drawing and players loading as a card shows one */
  /* soft and grain, as "/", took it from 290.2 to 292.4 on 2 Nov 2026 */
  /* the color reader, as "/", took it from 292.8 to 295.1 on 3 Nov 2026 */
  /* the tags its hero shows and the rules that paint an effect's first frame behind a page, finished by soft and grain
     (engine/effect-embed.ts, 0.55 KB, a chunk of its own once every other page's start left it), took it from 295.7
     to 296.2 on 3 Nov 2026 */
  /* it stood at 295.9 with papercut as an effect (d5cdb607 and sg/papercut, 3 Nov 2026); the vector stills drawn a
     task's and a frame's share at a time (FxArt.tsx, which this page's cards draw with: a list's papercut stills held
     the page up to 0.7 s at once) and the effects' kind fact for a still that stands in for its first frame took it
     to 296.2 */
  /* the editor's MP4 (3 Nov 2026: editor/formats.ts's MP4 link and the strip's chip while a download is made, which
     this page's strip shares) took it from 296.9 to 297.2 to 297.3, by the build */
  /* the silk, the rosette and the papercut among its looks (3 Nov 2026): the hero's layer for them
     (editor/FxLayer.tsx, 1.2 KB, as the glass's and the blob's are this page's own) and the colors they lay, which its
     checks read for words on them (features/examples/paint.ts), took it from 297.5 to 299.9; soft and grain on its
     pictures' looks (the soft gradient and the grain's layer of lib/picture.ts, the gradient a soft effect's edges thin
     to, editor/effect-under.ts, and the reach of a soft picture's blur its checks read) to 301.3 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "a palette's examples": {
    route: "src/routes/$id/examples.tsx",
    /* what it awaits before it hydrates (client.tsx, 8 Nov 2026): the hero's module and the field effects' colors, their
       definitions and scene with them (kit/colors.ts), which its checks read for words on them, asked for at once.
       Counted here, with the sandstone's definition (kit/fields/strata.ts) and its steps, and the zen garden's until
       it left on 10 Nov 2026, they took it from 291.2 to 296.8; it stood at 299.4 with two more field effects'
       definitions the same day, and with the sandstone's alone it stands at 295.3, from 296.9 (10 Nov 2026) */
    also: ["src/features/examples/hero.ts", "../../packages/engine/src/kit/colors.ts"],
    /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
       waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
       it from 300.71 to 302.92 */
    /* a color's exact codes, as "/", took it from 302.97 to 303.07 on 28 Dec 2026; what makes its copies and files comes
       once the page stands (features/editor/pressed.ts), which with the pages' lighter start took it to 296.5 on
       30 Dec 2026 */
    budget: 300.1
  },
  /* the silk and the rosette as effects took it from 224.7 to 225.1 on 2 Nov 2026, as every page; soft and grain (the
     view's parts in every address, the header's swatch) from 225.2 to 226.6 */
  /* the color reader, as "/", took it from 226.8 to 229.2 on 3 Nov 2026 */
  /* the strings (5 Nov 2026) took it to 230.1, over, and the field effects with the sandstone's steps (8 Nov 2026), as
     "/collections", to 230.7 */
  /* the dimple (10 Nov 2026), as "/", took it to 230.94 */
  /* the aurora, as "/", took it from 231.2 to 232.3 on 11 Nov 2026 */
  /* the press drawn before its page is begun, as "/collections", took it from 232.9 to 233.1 on 17 Nov 2026. What
     Google's guides of Oct to Dec 2026 ask of every page took it from 233.45 to 233.51 on 4 Dec 2026, 0.06 KB of the
     start every page shares: the tag Search puts on a link from its AI features (googsrc) read as a campaign's, the
     word that lets a result show an indexed page's picture large, and a search that found nothing answered 404 */
  /* the Appearance menu's press answered before its effect tiles' pictures (ui/drawn.ts, 5 Dec 2026), 0.12 to 0.14
     KB of the start every page shares, took it from 233.55 to 233.67 */
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
     waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
     it from 233.70 to 235.91 */
  /* a color's exact codes, as "/", took it from 235.94 to 236.0 on 28 Dec 2026 */
  /* what names a palette, the pages' heads and the lists' own code out of every page's start took it from 236.0 to
     206.4 on 30 Dec 2026 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  "/newsletter": { route: "src/routes/newsletter.tsx", budget: 210.5 },
  /* soft and grain, as /newsletter, took it from 249.3 to 250.8 on 2 Nov 2026, and over the effects (as /palettes)
     to 251.0 on 3 Nov 2026 */
  /* the color reader, as "/", took it from 251.0 to 253.4 on 3 Nov 2026; 253.99 at 7f486b89, and on 4 Nov 2026 the
     lists' edge times (features/gallery/load.ts), none of its code, renamed chunks it imports: 19 bytes more gzipped */
  /* the strings' ground (8 Nov 2026, John: "also strings needs a way to accept a bgc"): which effects take a ground
     and what none is (engine/effect.ts EFFECT_KINDS' ground), and a ground read, kept and written for any effect that
     takes one (effectGround, CLEAR_GROUND, effectBare, parseEffect, effectLook, effectLookParts, fxStillKey), 0.12 KB
     of the start every page shares, took it past 255 to 255.13 */
  /* the aurora, as "/", took it from 255.6 to 256.6 on 11 Nov 2026 */
  /* a collection's title saying its hex codes in every language (page-meta.ts, in the start every page shares: each
     language's shorter count and the width of kana, Han and Hangul) took it from 257.4 to 257.5 on 22 Nov 2026, and
     the others by 0.1 inside their budgets */
  /* the Appearance menu's press answered before its effect tiles' pictures (ui/drawn.ts, 5 Dec 2026), 0.12 to 0.14
     KB of the start every page shares, took it from 257.98 to 258.10 */
  /* the page's own words, said again in design tools' and art schools' terms with a sixth recipe (5 Dec 2026, John:
     "this copy is terrible. Edit it."), took it from 258.10 to 258.9: the English is the messages' key, so the route
     ships every sentence of it */
  /* the slow-press report (app/slow-press.ts, 6 Dec 2026), installed before the app starts so a press that
     waits on the start is told, and a visit that leaves inside it, 2.22 KB of the start every page shares, took
     it from 258.93 to 261.15 */
  /* what a list answers with as the server drew it, which every page's start carries (features/reading/Still.tsx), and
     the color controls and the names it shows in chunks of their own, where they were a part of the start, took it from
     261.2 to 264.5 on 30 Dec 2026 */
  /* the same two, as "/", took it half a KB further on 30 Dec 2026 */
  /* its plots' dots under a finger, as "a palette, its parts in", took it to 267.4 on 31 Dec 2026 */
  "/about": { route: "src/routes/about.tsx", budget: 270 },
  /* the editor's state and actions over a gradient of the page's own, the color fields and their picker, the styles'
     tiles and the CSS pane, 31 Dec 2026 */
  "/gradient-generator": { route: "src/routes/gradient-generator.tsx", budget: 255.2 }
};
/** What every page asks for as it starts: the tab's icon, drawn again as the page first changes what it paints. */
const EVERY_PAGE = ["src/app/tab-icon.ts"];

const BUDGETS = {
  // the blob's controls and a collection's For the bots section (its bot, its picture and its strip) took the one
  // stylesheet from 28.8 KB to 29.1 on 30 Oct 2026; a palette's examples page (features/examples) to 30.6 on 31 Oct,
  // and its rebuild as six sections with a masonry of ten media (10.4 KB of its own, gzipped alone) from 31.0 to 35.4
  // the same day; the ad in a palette list's first cell (features/list/ListAd.module.css) from 36.7 to 37.1 on 27 Nov
  // 2026; the strips of a collection's colors and the column its export stands in (features/collections/
  // colors.module.css), and a color's code shown in the reader's own format from the first paint (ui/spelled.module.css
  // and ColorCodes.module.css), from 37.0 to 37.7 on 28 Dec 2026; the ad's scene drawn by the page
  // (list/AdScene.module.css), a finger's screen with nothing blurred (ui/base.css) and a palette's first screen as the
  // server draws it (editor/Editor.module.css), to 38.3 on 30 Dec 2026; a plot's dots on a touch screen, and how far
  // around it a finger reaches them (ui/Plot.module.css), a tenth further on 31 Dec 2026
  // the gradient generator's page (features/generator/Generator.module.css), from 38.6 to 39.5 the same day; the foot of
  // a palette's picture on a touch screen (editor/Editor.module.css) to 39.9 on 1 Jan 2027, and what an audit on every
  // kind of device mended the same day, in twenty components, to 40.9
  stylesheet: 41.1,
  // the glass's Shadertoy text took the largest from 11.4 KB to 13.6 on 1 Nov 2026, until the Shadertoy spelling went
  // (3 Nov 2026); its GLSL and WebGL page and its WGSL and WebGPU page load apart, 4.0 and 6.7 KB, beside the pages'
  // design, 5.7. The aurora (11 Nov 2026): its model and its SVG writer (engine/aurora.ts, aurora-svg.ts), which
  // the vector effects' stills load with, as each of theirs does (engine/fx-still.ts, loaded as a page first draws
  // a still the server did not), took that chunk from 11.9 KB to 14.5, the largest a press loads. Its lighter SVGs
  // (17 Nov 2026, John: "the aurora vector representation is really heavy"): the writer that reads its light on a fan
  // of rays, keeps the rays and stops the light needs, lays the tents between them and writes the still as greys with
  // the palette's tables (engine/aurora-svg.ts) took the chunk from 14.7 to 16.5, for a still of 20 KiB where it was
  // 36 in every page that shows one, and sixteen of them 12 KiB of a list's compressed page where they were 72. Its
  // likeness to its shader (17 Nov 2026, John, of those SVGs: "the vector does not look like the shader. its
  // important there's parity there"): the still as its light in a small JPEG the SVG holds, whose encoder is 1.8 KB
  // (engine/jpeg-greys.ts), where the wedges of greys and their fitting were 0.6, took the chunk from 16.5 to 17.7,
  // for a still of 13 KiB that lies within 1 of the shader's frame on a card where the wedges lay 2 to 6. Its colors
  // as the screen's (18 Nov 2026, John, of that still on his screen: "the initial vector is slightly a different color
  // than the shader"): the still as an indexed PNG whose own palette is the palette's colors, which a browser
  // shows as it shows the shader's canvas where it takes a filter's numbers for the screen's own; its writer and
  // the deflate under it (engine/indexed-png.ts, deflate.ts) are 2.4 KB where the JPEG's encoder was 1.8, and took
  // the chunk from 17.7 to 18.3
  onDemand: 18.5,
  names: 285,
  // the Worker counts the pages browsers load with the admins' reader of those counts (server/visits,
  // mcp/admin/visits.ts: 5 KiB). It starts with no language's messages and no old address's map: it reads a language's
  // catalog from the deploy's files when a request first needs it, and the maps when an address may first name an old
  // palette (server/i18n.ts, seo/legacy.ts), which took its start from 745 KiB to 226 on 24 Oct 2026. The examples page's
  // six sections, which the Worker renders, took it from 1347.4 KiB to 1374.7 on 31 Oct 2026. The glass's still as a
  // WebP (server/images/still.ts and libwebp's glue, loaded with the first still an isolate draws) took it from 1422.1
  // KiB to 1430.0 on 3 Nov 2026; libwebp's module itself, 346 KB and 129 gzipped, is WebAssembly, which this counts
  // no more than it counts the video's. It stood at 1445.2 KiB once the effects' soft and grain, papercut and the
  // shaders' finish were merged (sg/int at 3e00c5e0, 3 Nov 2026), and the effects' pictures and cards soft and grained
  // (engine/fx-frame.ts, server/images/effect-frame.ts and the finish's blurs, loaded with the first such picture an
  // isolate draws) took it to 1448.8 to 1449.0, by the build. The editor's MP4 (3 Nov 2026), whose chips the Worker
  // renders, and the clips' address read alike by the Worker and the reader's browser (engine/video.ts's videoAt,
  // lib/picture-size.ts) took it from 1449.2 to 1450.2 to 1450.3, by the build. The papercut's clips, its moving SVG
  // (a still at any speed since 3 Nov 2026), its script's route and the SVGs' grain laid as one image
  // (lib/grain-image.ts) took it to 1453.1 (pc/int, 3 Nov 2026); the total moves by up to 1.4 KiB between builds of the
  // same code, since the chunks that share a name are gzipped together in their hashes' order
  // (W/styles-lab/sg/pc-shader/tools/worker-hash-noise.mjs), so the budget stands that much over the build. The silk,
  // the rosette and the papercut on a palette's examples page (3 Nov 2026), which the Worker renders: the hero's layer
  // for them and the colors they lay, which the page's checks read (features/examples/paint.ts), took it from 1454.2
  // to 1455.7, and soft and grain on its pictures' looks to 1456.8. The selection's looks (4 Nov 2026: the effect a
  // palette was chosen playing and its soft and grain in what the cards, the editor and a collection's Add all hand
  // in, engine/effect-embed.ts effectRuleCss), and formats.ts drawing its PNGs without ui/figure.ts, which the bundler
  // now writes as a chunk of its own, took it from 1457.0 to 1458.2. The editor's PNG of a soft angular gradient drawn
  // as the canvas's own conic gradient (formats.ts gradientCanvas, 7 Nov 2026), about 0.2 of code and the rest its
  // chunk's new name, took it from 1458.5 to 1459.0 to 1459.2, by the build. The strings (5 Nov 2026): their model,
  // CPU drawing, SVG tracer (engine/strings.ts, strings-render.ts, strings-svg.ts and svg-fit.ts) and clips' plan,
  // which the Worker's SVG, CSS, PNG, cards and MP4 load with the first file of them asked for, took it to 1464.5. The
  // field effects (8 Nov 2026: the sandstone, and the zen garden until 10 Nov): the kit's scene, shading, CPU drawing,
  // tracer and SVG writers (engine/kit/scene.ts, shade.ts, render.ts, trace.ts, svg.ts), their definitions
  // (kit/registry.ts, fields/), their colors for the examples page (kit/colors.ts) and the clips' kit path, which the
  // Worker's SVG, CSS, PNG, cards, MP4 and examples page load with the first of them asked for, and their names and
  // entries in the tables that take one for every effect, took it from 1464.7 to 1479.4; their kernels' GLSL and WGSL,
  // which no server draws, stay out of it (kit/kernels.ts). With two more field effects the same day it stood at
  // 1480.7 to 1482.4, by the build, past 1481, when this was raised by 2 to stand the builds' spread over it, and it
  // was left so when they went. It stood at 1481.2 on 10 Nov 2026, when the zen garden's definition and its entries
  // left it at 1479.8 to 1480.1, by the build, the budget still that spread over it. The dimple (10 Nov 2026): its
  // model, CPU drawing and SVG writer (engine/dimple.ts, dimple-render.ts, dimple-svg.ts), which the Worker's SVG, CSS,
  // PNG and cards load with the first file of it asked for, its colors for the examples page, the words its files say
  // of it and its entries in the tables that take one for every effect took it to 1484.4; its shaders and their
  // pages, which no server writes, stay out of it, and it has no clip. The budget stands the builds' spread and one
  // more over it. The aurora (11 Nov 2026): its model, CPU drawing and SVG writers (engine/aurora.ts,
  // aurora-render.ts, aurora-svg.ts), which the Worker's SVG, CSS, PNG and cards load with the first file of it asked
  // for, the paths made from a number for the examples page (aurora-path-kinds.ts), its colors there, the words its
  // files and the guide say of it and of how a path is written, and its entries in the tables that take one for
  // every effect took it from 1486.6 to 1497.1 to 1497.3, by the build; it has no script and no shader pages yet.
  // Its clips (11 Nov 2026, John: "werre missing hte mp4 download"): what the engine keeps of each pixel for the
  // module (engine/video.ts auroraDraw: its place on the fan, its height over the range, what that height does to
  // the light), the clip's weight by its range and its words took it to 1497.2 to 1498.2, by the build. The budget
  // stands the builds' spread and one more over it. The aurora's still as a picture (14 Nov 2026, John of its cards:
  // "why does the preview look blurrier than it actually is when hovered?"): its route, its answer and the drawing of
  // its pixels (server/images/fx-picture.ts, engine/fx-picture-draw.ts), which load with the first picture an isolate
  // is asked for, and the strings' trace a page's worker asks for (engine/strings-svg.ts), took it from 1499.4 to
  // 1499.8 to 1501.0, by the build. The aurora's lighter SVGs (17 Nov 2026, John: "the aurora vector representation
  // is really heavy"): the same writer, which the Worker's SVG and CSS files and a page's stills load with the first
  // of them asked for, took it from 1501.2 to 1502.8 to 1503.6, by the build; it writes a still in 5 ms where the old
  // took 10, and a list's sixteen in 27 where they took 233. Its likeness to its shader (17 Nov 2026, John: "the
  // vector does not look like the shader. its important there's parity there"): the same encoder and the still's
  // picture, in the Worker as in the stills' chunk, took it from 1502.8 to 1503.6 to 1504.3 to 1504.7, by the build.
  // The budget stands the builds' spread and one more over it. The ad in a palette list's first cell (27 Nov 2026),
  // which the Worker draws in every list it answers, took it from 1506.2 to 1507.6. The search for agents (30 Nov
  // 2026: the palette search in Markdown at /.well-known/search, its answer loaded with its first request, and its
  // tags in every page's head) took it from 1507.4 to 1510.3. The Spanish titles of a collection of one color (3 Dec
  // 2026: their four forms and 17 more colors' names, in every language's catalog) took it to 1513.4. The About
  // page's own words (5 Dec 2026, John: "this copy is terrible. Edit it."), which the Worker renders: said again in
  // design tools' and art schools' terms, with a sixth recipe and what llms.txt says of the page, they took it from
  // 1513.0 to 1513.1 to 1513.9 to 1514.6, by the build. The budget stands the builds' spread over it. The slow-press
  // report (6 Dec 2026: its route, its reader, its count and the privacy notice's speed reports) took it from 1514.21
  // to 1516.59. A collection's tag read as the site says it in another language (6 Dec 2026: the snapshot's keeping
  // of those words, the job that gathers them and the searches' reading through them) took it from 1515.7 to 1517.1,
  // by the build: its code is 0.4 of that, chunk by chunk, and the rest the order the renamed chunks are read in.
  // The budget stands the builds' spread over it. Seven builds of 6 to 8 Dec 2026, of code within a kilobyte of one
  // another, stood between 1516.1 and 1517.9 by that order alone, so the budget stands a kilobyte and a half over
  // the highest of them. The MCP server's open door (18 Dec 2026, John: "the grabient mcp needs to be unauthed"): who
  // a request with no token is and what it may spend (server/mcp/open.ts), the server answering both kinds of caller,
  // its owner's alert, and the words the agent files, the skill and the connect page say of it took it from 1518.0 to
  // 1520.5 to 1521.0, by the build, and left its first request at 177.5. The budget stands a kilobyte and a half
  // over the highest of them. A collection's colors worked out in one place for its page, its sheet, its Markdown, its
  // JSON and an agent's answer (28 Dec 2026: engine/listed.ts, server/collections/color.ts), its strips as the server
  // writes them, and their words in 16 languages took it from 1522.1 to 1523.2 to 1524.4, by the build. The budget
  // stands as far over the highest of them. The new versions of Solid, the router and Start, and the lists as documents
  // of their own, whose components the Worker still carries and draws them with (server/gallery/groups.tsx beside them),
  // left it where it stood on 30 Dec 2026: 1525.5
  // the gradient generator and its words in 16 languages, from 1526.6 to 1537.6 on 31 Dec 2026, and the audit's mends to
  // the components it draws pages with to 1540.1 on 1 Jan 2027
  worker: 1541.5,
  // The worker a reader's first Download MP4 starts (features/editor/video-worker.ts): an asset of the download's
  // chunk, which the manifest names as no chunk of its own, so it is measured apart. It carries the engine's drawing of
  // every effect a clip is drawn of, their finish and the MP4 writer, 19.5 KB on 3 Nov 2026; the module it draws with
  // (engine/video/video.wasm, 137 KB, 44.5 gzipped) is WebAssembly, which this counts no more than the Worker's.
  // The papercut's clips put its scene in it too (engine/papercut.ts's levels, relief and colors): 21.9 KB on 3 Nov 2026.
  // The strings' clips, their scene (engine/strings.ts's designs, colors and levels' span): 23.5 KB on 5 Nov 2026.
  // The field effects' clips (8 Nov 2026): the kit's drawing of a frame through the module (engine/video.ts kitDraw,
  // kit/scene.ts, the shadow's steps of kit/shade.ts), the definitions it draws and weighs a clip by (kit/registry.ts,
  // fields/: the sandstone's, and the zen garden's until 10 Nov) and the sandstone's steps (a clip's levels as the
  // view's steps space them, kit/scene.ts kitSteps and the scene's steps and hops, the soft shadow's rise from them,
  // video.ts kitDraw, and an effect's steps read from its address, engine/effect.ts parseEffect, effectSteps): 27.5 KB.
  // With two more field effects' definitions it stood at 30.003 the same day, past 30, when this was raised, and it
  // was left so when they went. With the sandstone's definition alone it stands at 26.2, from 27.7 (10 Nov 2026).
  // The aurora's clips (11 Nov 2026): its scene, the maker of its two tiles, its range's pieces and the path's reader
  // (engine/aurora.ts, aurora-path.ts) and what its drawing keeps of each pixel (video.ts auroraDraw) took it from
  // 27.2 to 30.5
  mp4Worker: 32,
  // The worker a page starts with the first strings card at an angle and shape no still has traced
  // (features/editor/still-worker.ts, 14 Nov 2026): an asset of the chunk that starts it (fx-trace.ts), measured
  // apart as the MP4 worker is. It carries the strings' model and tracer (engine/strings.ts, strings-svg.ts,
  // svg-fit.ts) and the colors they read: 5.9 KB
  stillWorker: 7,
  // soft and grain (2 Nov 2026): the view's two parts in every address the Worker reads and redirects, and the CSS
  // writer's grain, took it from 236.5 to 237.3; the blur and the grain's tile load with the first file that asks. The
  // color reader (engine/written-color.ts), which the search, the pages' titles and the MCP read, took it from 237.5
  // to 239.7 on 3 Nov 2026. Titles naming the effect a palette plays in its style's place (engine/effect.ts's
  // EFFECT_WORDS and effectView, the pages' metadata, the MCP's cards and a collection's files) took it from 240.9 to
  // 241.2 on 6 Nov 2026. What each effect hands over in each form (engine/effect.ts's EFFECT_KINDS, 5 Nov 2026,
  // their reasons apart in effect-why.ts, which no start loads) and a sixth effect took it to 241.3. The field effects
  // (8 Nov 2026: their kinds, the facts they share and their names, engine/kit/kinds.ts and names.ts, the steps the
  // sandstone takes, and the tables that take an entry for each, the cards' drawings among them) took it from 241.8 to
  // 242.7, where the zen garden's entries leaving (10 Nov 2026) left it: 242.6 to 242.7, by the build. The dimple
  // (10 Nov 2026: its kind, its facts, what moves each effect, its words and its card's drawing) took it to 242.87,
  // within that spread of 243. The aurora (11 Nov 2026: its kind, its facts, its words, its card's drawing and the
  // reader and writer of its range's path, engine/aurora-path.ts, which every address the Worker reads and redirects
  // goes through) took it from 243.2 to 244.5. The search for agents (30 Nov 2026: its address, its tags and its
  // cache key, and the montage's address split into a chunk of its own, since the answer's chunk, which loads with its
  // first request, shares the search's routes with the start) took it from 245.4 to 246.3. The Spanish titles of a
  // collection of one color (3 Dec 2026: the pages' metadata choosing them, their English and the colors' names) took
  // it to 246.6. The readers' own day of searches by the model (6 Dec 2026: its limit, and the search's choice
  // between the two days by who asked) took it from 246.62 to 246.72, and it stands at 246.73 with the About page's
  // words of the same day. The slow-press report (6 Dec 2026: its route, its limits and its count, its reader loading
  // with the first report) took it from 246.73 to 246.82. A collection's tag read as the site says it in another
  // language (6 Dec 2026: the snapshot's keeping of those words, their lookup, and the palettes' and the collections'
  // searches reading through it; the job that gathers them loads with the schedule) took it from 246.82 to 247.07.
  // Words of form alone answered with the most liked palettes (6 Dec 2026: the search telling such words and reading
  // the gallery's list for them, and what tells an app of such an answer saying so) took it to 247.2. The snapshot's
  // build, which only the schedule's job runs, moved out of the module every search reads (packages/search/src/build.ts,
  // 6 Dec 2026): with a tag's own word read before a slip and the collections' letters read by the tag, it stands at
  // 246.39, and no other chunk of the start was split. Searches in the site's other languages read as their readers
  // type them (9 Dec 2026: Arabic folded and read without its article, a lone Chinese color, each language's words for
  // a color's code and its shades set aside) took it to 247.0 in Workers Builds' build. The MCP server's open door
  // (18 Dec 2026): the entries of its limits, which every reader of a limit loads, took it from 247.1 to 247.2 on
  // this machine, a tenth under where its budget stood, so the budget stands as far over it as it did before. The
  // versions of Solid, the router and Start of 30 Dec 2026 took it from 247.3 to 276.2, with one copy of seroval, which
  // writes a page's data, for all three (pnpm-workspace.yaml's overrides): a second was 5.3 more
  // the generator's other names and its place in the sitemap, half a KiB, on 31 Dec 2026
  workerStart: 277.1,
  // the palette files' writers (files/palette-files.ts) load with the router rather than with the Worker's start, since
  // the cache keys read an SVG's size from files/address.ts: 6.5 KiB off the start, 5.6 on here (24 Oct 2026). Soft and
  // grain took it from 172.1 to 175.3 on 2 Nov 2026: the pages' Appearance fields and pictures as the server renders
  // them, the SVG writer's placed stops and grain pattern, the painter's soft reads and grain, and the pictures' keys.
  // It stood at 176.5 at the effects' finished SVG (d5cdb607, 3 Nov 2026: every SVG's grain laid as tiles of its image,
  // since one image of the picture's size, grain-tiles.ts grainSvg, and an effect's SVG, card and addresses named by
  // its soft and grain); papercut adds nothing
  // here, its drawing loading with the first file or card of it. The search for agents' route and the head's agent
  // tags (30 Nov 2026) took it from 177.0 to 177.1. An answer that is never fresh read again as its page starts,
  // whatever the clocks say (6 Dec 2026: lib/query.ts, which the server's render carries with the browser's), took it
  // from 177.38 to 177.44 here, and Workers Builds' own build may stand up to 0.07 over a build here (86 of its 301
  // chunks differ), which this was raised 0.1 for. It stood at 177.51 with the slow-press report (6 Dec 2026) and
  // stood between 177.52 and 177.54 after that day's search changes, none of which loads here: the chunks beside it
  // were renamed, and a name is a few bytes. That left as little as 0.06 under the budget, inside the same spread, so
  // it is raised 0.1 again. The strips of a collection's colors as the server writes them (28 Dec 2026:
  // features/collections/strips-draw.ts and the page's lower part, Foot.tsx and Colors.tsx) took it from 177.53 to
  // 178.63, and it stands as far under. The lists' and the palette's components, which load with the
  // first page of theirs and no longer with the router (30 Dec 2026), took it to 164.4, and the routes' own way to ask
  // for code a deploy may have taken away (31 Dec 2026: app/needed.ts) to 165.0
  // the generator's route, and what its page says of itself to a search engine and to an agent, took it to 165.4 the
  // same day, and what every page's frame does since the audit (1 Jan 2027: app/navigation.ts) to 166.5
  firstRequest: 166.9
};

const out = process.argv[2] ?? ".cloudflare/output";
const assets = join(out, "v0/workers/default/assets");
const bundle = join(out, "v0/workers/default/bundle");
const read = (path: string) => readFileSync(path);
const manifestOf = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(dir, ".vite/manifest.json"), "utf8"));

/** Every chunk the keys' static imports reach, the keys' own included. */
function closure(manifest: Manifest, keys: string[]): Set<string> {
  const reached = new Set<string>();
  const visit = (key: string) => {
    const chunk = manifest[key];
    if (!chunk) throw new Error(`The manifest has no chunk for ${key}: update budget.ts`);
    if (reached.has(chunk.file)) return;
    reached.add(chunk.file);
    for (const next of chunk.imports ?? []) visit(next);
  };
  for (const key of keys) visit(key);
  return reached;
}

const gzip = (bytes: Buffer, level?: number) => gzipSync(bytes, level ? { level } : {}).length;

const rows: { name: string; size: number; budget: number; unit: number }[] = [];

const client = manifestOf(assets);
const entry = Object.keys(client).find(key => client[key]?.isEntry);
if (!entry) throw new Error("The client's manifest names no entry");
// level 9 per file, as Vite's report measures, the closest of gzip's levels to the zstd and brotli readers receive
const clientGzip = (file: string) => gzip(read(join(assets, file)), 9);
const started = new Set<string>();
/** The manifest's key for the chunk a route's component is split into, with whatever the route groups with it. */
const componentOf = (route: string) => {
  const split = `${route}?tsr-split=`;
  const key = Object.keys(client).find(
    key => key.startsWith(split) && key.slice(split.length).split("---").includes("component")
  );
  if (!key)
    throw new Error(
      `The manifest has no component chunk for ${route}: update the pages in budget.ts`
    );
  return key;
};
for (const [page, { route, also = [], budget }] of Object.entries(PAGES)) {
  const files = closure(client, [entry, componentOf(route), ...EVERY_PAGE, ...also]);
  for (const file of files) started.add(file);
  const size = [...files].reduce((sum, file) => sum + clientGzip(file), 0);
  rows.push({ name: `start JS, ${page}`, size, budget, unit: KB });
}

const chunks = Object.values(client);
const sheet = chunks.find(chunk => chunk.file.endsWith(".css"));
if (!sheet) throw new Error("The client's manifest names no stylesheet");
rows.push({
  name: "stylesheet",
  size: clientGzip(sheet.file),
  budget: BUDGETS.stylesheet,
  unit: KB
});

const onDemand = chunks
  .filter(chunk => chunk.file.endsWith(".js") && !started.has(chunk.file))
  .map(chunk => ({ file: chunk.file, size: clientGzip(chunk.file) }))
  .sort((a, b) => b.size - a.size)[0];
if (onDemand) {
  const name = `largest on-demand chunk (${onDemand.file.replace(/^assets\//, "")})`;
  rows.push({ name, size: onDemand.size, budget: BUDGETS.onDemand, unit: KB });
}
const mp4Worker = client["src/features/editor/video-download.ts"]?.assets?.find(file =>
  /\/video-worker-[\w-]+\.js$/.test(file)
);
if (!mp4Worker) throw new Error("The build wrote no MP4 worker: update budget.ts");
rows.push({
  name: "the MP4 worker",
  size: clientGzip(mp4Worker),
  budget: BUDGETS.mp4Worker,
  unit: KB
});
const stillWorker = client["src/features/editor/fx-trace.ts"]?.assets?.find(file =>
  /\/still-worker-[\w-]+\.js$/.test(file)
);
if (!stillWorker) throw new Error("The build wrote no stills' worker: update budget.ts");
rows.push({
  name: "the stills' worker",
  size: clientGzip(stillWorker),
  budget: BUDGETS.stillWorker,
  unit: KB
});

const names = readdirSync(join(assets, "assets")).find(file => /^color-names-.*\.txt$/.test(file));
if (!names) throw new Error("The build wrote no precise color names file");
rows.push({
  name: "precise color names",
  size: clientGzip(join("assets", names)),
  budget: BUDGETS.names,
  unit: KB
});

/* The Worker as its deploy measures it: every module, gzipped together at gzip's default level. */
const modules: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (path.endsWith(".js")) modules.push(path);
  }
};
walk(bundle);
const worker = gzip(Buffer.concat(modules.map(read)));
rows.push({ name: "Worker, all modules", size: worker, budget: BUDGETS.worker, unit: KIB });

/* What an isolate loads and runs before its first answer: the entry and every chunk its static imports reach. */
const server = manifestOf(bundle);
const serverEntry = Object.keys(server).find(key => server[key]?.isEntry);
if (!serverEntry) throw new Error("The Worker's manifest names no entry");
const isolate = closure(server, [serverEntry]);
const bundleGzip = (files: string[]) =>
  files.reduce((sum, file) => sum + gzip(read(join(bundle, file))), 0);
rows.push({
  name: "Worker, isolate start",
  size: bundleGzip([...isolate]),
  budget: BUDGETS.workerStart,
  unit: KIB
});
/* What the first request through Start adds: the router and every chunk its static imports reach, each route's module
   among them. A handler's import that only its own requests need belongs inside the handler, and this catches one that
   is not. */
const routed = [...closure(server, ["src/router.tsx"])].filter(file => !isolate.has(file));
rows.push({
  name: "Worker, first request through Start",
  size: bundleGzip(routed),
  budget: BUDGETS.firstRequest,
  unit: KIB
});
/* The site's ceilings load with the first work no cache holds (server/ceiling.ts): an import from the start would fit
   either budget above and still slow every isolate's start, so its place is checked apart. */
const ceiling = server["src/server/ceiling.ts"];
const ceilingLazy =
  !!ceiling?.isDynamicEntry && !isolate.has(ceiling.file) && !routed.includes(ceiling.file);

const over = rows.filter(row => row.size > row.budget * row.unit);
const width = Math.max(...rows.map(row => row.name.length));
for (const row of rows) {
  const unit = row.unit === KB ? "KB" : "KiB";
  const size = (row.size / row.unit).toFixed(1).padStart(7);
  const budget = String(row.budget).padStart(5);
  const mark = over.includes(row) ? "  OVER" : "";
  console.log(`${row.name.padEnd(width)}  ${size} ${unit.padEnd(3)} of ${budget}${mark}`);
}
console.log(
  "gzip: each client file at level 9; the Worker at the default level, all of it as one and its parts chunk by chunk"
);
if (!ceilingLazy)
  console.error("the ceiling must load on demand: import src/server/ceiling.ts lazily");
if (over.length) {
  console.error(
    `${over.length} over budget: trim what grew, or raise its budget in scripts/budget.ts`
  );
}
if (over.length || !ceilingLazy) process.exit(1);

import { K_MAX, K_MIN } from "@grabient/engine";
import { luminance } from "@grabient/engine/contrast.ts";
import { type ColorKind, cardBackground, colorKind, gradientCss } from "@grabient/engine/css.ts";
import { STEPS_MIN, type Style } from "@grabient/engine/view.ts";
import { localHref, t } from "@grabient/i18n";
import { APPEARANCE_OPTIONS, AppearanceMenu } from "@grabient/ui/Appearance.tsx";
import { announce } from "@grabient/ui/announce.ts";
import { Button } from "@grabient/ui/Button.tsx";
import { createDone } from "@grabient/ui/done.ts";
import { FormatStrip, SWATCH_CHIPS } from "@grabient/ui/FormatStrip.tsx";
import { createFlashGuard } from "@grabient/ui/flash.ts";
import { HexField } from "@grabient/ui/HexField.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { createLive, createMedia } from "@grabient/ui/live.ts";
import { reducedMotion } from "@grabient/ui/motion.ts";
import { PaletteCode } from "@grabient/ui/PaletteCode.tsx";
import { Pane } from "@grabient/ui/Pane.tsx";
import { phrased } from "@grabient/ui/phrases.tsx";
import { Rule } from "@grabient/ui/Rule.tsx";
import { PageStrip } from "@grabient/ui/StopStrip.tsx";
import { Text } from "@grabient/ui/Text.tsx";
import { createMemo, createSignal, For, flush, Show, useContext } from "solid-js";
import { ShellContext } from "../../app/shell.ts";
import { toast } from "../../app/toast.ts";
import { codeFormat } from "../../lib/color-format.ts";
import { relTo } from "../../lib/rel.ts";
import { readSeedPage } from "../editor/address.ts";
import { Actions } from "../editor/Controls.tsx";
import { cssSource } from "../editor/css-source.ts";
import { paletteBindings } from "../editor/keys.ts";
import { STRIP_COPY, STRIP_FILES } from "../editor/taken.ts";
import { createTakes } from "../editor/takes.ts";
import { useTaken } from "../palette-use/use.ts";
import styles from "./Generator.module.css";
import { createGenerator, type Generator } from "./generator.ts";
import { STARTS, type Start } from "./starts.ts";

/* /gradient-generator: a gradient made from a list of colors, for a reader who came to make one and has never been
   here. The editor shapes a palette by its curves and keeps how it is drawn behind the header; this says what each
   thing is, on one screen: the picture with the editor's own copies over it, the colors as hex codes, the styles as
   tiles, and the CSS. The parts are the editor's, over a gradient of the page's own (generator.ts), and the editor is
   a press away with the same gradient. Under the tool, gradients to start from, each from a collection it leads to,
   and what a first gradient needs to know. */

/** The pixels a picture of the gradient is taken at: a screen's, since most are taken for a background. */
const PIXELS = { width: 1920, height: 1080 };

export function GeneratorPage() {
  const shell = useContext(ShellContext);
  const live = createLive();
  const g = createGenerator();
  const drawn = () => ({ seed: g.seed(), style: g.style(), steps: g.steps(), angle: g.angle() });
  shell?.keys(() => paletteBindings(g));
  shell?.paint(() => [drawn()]);
  /* the CSS as its pane shows it, and as every copy, file and address of it on the page is: in hex, as the colors are
     typed, until the reader chooses another spelling here or in Settings */
  const [spelling, spell] = createSignal<ColorKind | null>(null);
  const kind = () => spelling() ?? codeFormat();
  const used = (action: "copy" | "download", format: string) =>
    useTaken(action, format, { surface: "generator", colors: kind() }, [drawn()]);
  let tool!: HTMLDivElement;
  /* a gradient started from is seen: its press is under the tool */
  const start = (from: Start) => {
    const page = readSeedPage(
      from.seed,
      new URLSearchParams({
        style: from.style,
        steps: String(from.steps),
        angle: String(from.angle)
      })
    );
    if (!page) return;
    g.startFrom(page);
    tool.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
  };
  const source = createMemo(() =>
    cssSource(g.stopsTaken(), { style: g.style(), angle: g.angle() }, { initial: codeFormat() })
  );
  /* what takes the gradient away, for the strip over the picture and the presses under the controls */
  const takes = createTakes({
    live,
    taken: () => ({
      ...drawn(),
      size: null,
      pixels: PIXELS,
      stops: g.stopsTaken(),
      colors: kind()
    }),
    used
  });
  return (
    <main id="main" class={styles.page}>
      <header class={styles.heading}>
        <Text variant="title" as="h1">
          {phrased(t("CSS gradient generator"))}
        </Text>
        <Text variant="lede">
          {t(
            "Choose 2 to 8 colors and copy a smooth gradient as CSS, SVG or PNG. It's free, with no account."
          )}
        </Text>
      </header>
      <div ref={tool} class={styles.tool}>
        <Picture generator={g} takes={takes} live={live} onCopy={() => used("copy", "hex")} />
        <Controls generator={g} takes={takes} />
        <div class={styles.code}>
          <PaletteCode
            fill
            sources={[source()]}
            onSpell={(_id, as) => spell(colorKind(as))}
            onCopy={(_id, _text, as) => used("copy", `code:css${as ? `:${as}` : ""}`)}
          />
        </div>
      </div>
      <Starts onStart={start} />
      <Words generator={g} />
    </main>
  );
}

/* a picture's lights, for the flash guard */
const lights = (paints: readonly { hex: string }[]) => paints.map(p => luminance(p.hex));

type Takes = ReturnType<typeof createTakes>;

/** The gradient, with the way to the editor over its top, what takes it away over its foot, and its colors under it. */
function Picture(props: {
  generator: Generator;
  takes: Takes;
  live: () => boolean;
  /** a color of the strip copied */
  onCopy: () => void;
}) {
  const g = props.generator;
  const { copy, download, link } = props.takes;
  const narrow = createMedia("(max-width: 900px)", props.live);
  /* Random and Invert repaint it whole: it never flashes */
  const calm = createFlashGuard(g.shownStops, lights);
  const art = () => {
    const paint = (stops: string[]) => gradientCss(stops, g.shownStyle(), g.angle());
    return { "--art": paint(calm().map(s => s.hex)), "--art-p3": paint(calm().map(s => s.p3)) };
  };
  const marks = () =>
    g.shownKeyframes().map((k, i, all) => ({ t: i / (all.length - 1), paint: k.paint ?? k.hex }));
  return (
    <div class={styles.show}>
      <div class={styles.picture}>
        <div class={styles.art} role="img" aria-label={t("The gradient")} style={art()} />
        <div class={styles.open}>
          <Button variant="art" size="lg" href={localHref(g.address())} rel="nofollow">
            {t("Open in the editor")} <Icon name="arrow" size={14} />
          </Button>
        </div>
        <div class={styles.takes}>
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
        </div>
      </div>
      <PageStrip stops={g.shownStops()} marks={marks()} short={narrow()} onCopy={props.onCopy} />
    </div>
  );
}

/** The colors, how they are drawn, what changes them all at once, and the two forms most take: the CSS for a page, and
    a picture for anything else. */
function Controls(props: { generator: Generator; takes: Takes }) {
  const g = props.generator;
  const [copied, mark] = createDone();
  const copyCss = async () => {
    if (!(await props.takes.copy("css"))) return;
    mark(true);
    announce(t("Copied"));
  };
  let side!: HTMLDivElement;
  let list!: HTMLDivElement;
  let picker!: HTMLInputElement;
  const field = (i: number) => list.querySelectorAll("input")[i];
  /* a color added is the reader's to say: the keyboard goes to it, and a finger's stays put away */
  const add = (event: MouseEvent) => {
    const finger = "pointerType" in event && event.pointerType === "touch";
    g.addColor();
    if (!finger) requestAnimationFrame(() => field(g.K() - 1)?.focus());
  };
  /* a color taken out: the keyboard, whose press is a click no pointer made, stays among the colors, on the one now in
     its place */
  const remove = (i: number, event: MouseEvent) => {
    g.removeColor(i);
    if (event.detail) return;
    flush();
    field(Math.min(i, g.K() - 1))?.focus();
  };
  const picked = async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    const read = await import("../search/image.ts").then(m => m.readImage(file)).catch(() => null);
    const hexes = read?.samples.map(s => s.hex) ?? [];
    /* a picture of one color is a gradient from it to itself, for the reader to go on from */
    if (!hexes.length || !g.setColors(hexes.length > 1 ? hexes : [hexes[0]!, hexes[0]!]))
      toast(t("Couldn't read this image."));
  };
  const paint = (style: Style) =>
    gradientCss(
      g.stops().map(s => s.paint ?? s.hex),
      style,
      g.angle()
    );
  return (
    <div ref={side} class={styles.side}>
      <Pane variant="paper">
        <div class={styles.controls}>
          <section class={styles.group} aria-labelledby="generator-colors">
            <div class={styles.head}>
              <Text variant="h3" as="h2" id="generator-colors">
                {t("Colors")}
              </Text>
              <Button variant="ghost" size="sm" onClick={() => picker.click()}>
                <Icon name="image" size={14} /> {t("From an image")}
              </Button>
              <input
                ref={picker}
                type="file"
                accept="image/*"
                hidden
                onChange={() => void picked()}
              />
            </div>
            {/* in the order the picture has them, which runs from left to right in every language */}
            <div ref={list} class={styles.colors} dir="ltr">
              <For each={g.keyframes()} keyed={false}>
                {(color, i) => (
                  <HexField
                    label={String(i + 1)}
                    name={t("Color {number}", { number: i + 1 })}
                    quiet
                    value={color().hex}
                    onCommit={hex => g.setColor(i, hex)}
                    onPick={hex => void g.setColor(i, hex, false)}
                    beside={() => side}
                    end={
                      <Button
                        icon
                        variant="ghost"
                        disabled={g.K() <= K_MIN}
                        keep
                        aria-label={t("Remove color {number}", { number: i + 1 })}
                        tip={t("Remove")}
                        onClick={event => remove(i, event)}
                      >
                        <Icon name="close" size={14} />
                      </Button>
                    }
                  />
                )}
              </For>
              <Show when={g.K() < K_MAX}>
                <div dir="auto">
                  <Button size="lg" full onClick={add}>
                    <Icon name="plus" size={14} /> {t("Add a color")}
                  </Button>
                </div>
              </Show>
            </div>
          </section>
          <Rule />
          <AppearanceMenu
            flat
            options={APPEARANCE_OPTIONS}
            style={g.style()}
            steps={g.steps()}
            angle={g.style().startsWith("radial") ? null : g.angle()}
            stepsMin={Math.max(STEPS_MIN, g.K())}
            stepsBy={g.K() - 1}
            bg={paint}
            onPeek={style => g.peekStyle(style)}
            onStyle={style => {
              g.clearPeek();
              if (style !== "auto") g.setStyle(style);
            }}
            onSteps={steps => {
              if (steps !== "auto") g.setSteps(steps);
            }}
            onAngle={angle => {
              if (angle !== "auto") g.setAngle(angle);
            }}
          />
          <Rule />
          <Actions editor={g} listed />
          <div class={styles.ways}>
            <Button variant="primary" size="lg" full onClick={() => void copyCss()}>
              <Icon name={copied() ? "check" : "code"} size={14} />{" "}
              {copied() ? t("Copied") : t("Copy {format}", { format: "CSS" })}
            </Button>
            <Button size="lg" full wrap onClick={() => void props.takes.download("png")}>
              <Icon name="download" size={14} /> {t("Download PNG")}
            </Button>
          </div>
        </div>
      </Pane>
    </div>
  );
}

/** Gradients to start from, each over its collection's title, which leads to the rest of it. */
function Starts(props: { onStart: (from: Start) => void }) {
  return (
    <section class={styles.section} aria-labelledby="generator-starts">
      <Text variant="h2" id="generator-starts">
        {t("Start from a gradient")}
      </Text>
      <ul class={styles.starts}>
        <For each={STARTS}>
          {from => (
            <li class={styles.start}>
              <button
                type="button"
                class={styles.tile}
                aria-label={t("Start from {title}", { title: t(from.title) })}
                style={{
                  background:
                    cardBackground(from.seed, from.style, from.steps, from.angle) ?? undefined
                }}
                onClick={() => props.onStart(from)}
              />
              <a
                class={styles.title}
                href={localHref(`/${from.slug}`)}
                rel={relTo(localHref(`/${from.slug}`))}
              >
                {t(from.title)}
              </a>
            </li>
          )}
        </For>
      </ul>
    </section>
  );
}

/** What a first gradient needs to know, in as few words as it takes. The last picture is of the reader's own colors:
    as CSS blends them, and as Grabient does. */
function Words(props: { generator: Generator }) {
  const g = props.generator;
  const about = localHref("/about");
  return (
    <div class={styles.words}>
      <div class={styles.column}>
        <section class={styles.section}>
          <Text variant="h2">{t("How to make a gradient")}</Text>
          <ol class={styles.steps}>
            <li>
              {t("Choose your colors: type a hex code, pick one, or take them from an image.")}
            </li>
            <li>
              {t(
                "Choose linear, radial or angular, then set the steps and the angle. Steps are how many colors the CSS lists, yours among them: more of them make a smoother blend."
              )}
            </li>
            <li>
              {t(
                "Copy the CSS and paste it into your stylesheet, or save the gradient as an SVG or a PNG."
              )}
            </li>
          </ol>
        </section>
        <section class={styles.section}>
          <Text variant="h2">{t("Linear, radial or angular")}</Text>
          <Text variant="body">
            {t(
              "A linear gradient runs in a straight line: from left to right at 90°, from top to bottom at 180°. A radial gradient spreads out from the center. An angular gradient turns around it, and CSS calls it conic. Bands draw each step as one flat color."
            )}
          </Text>
        </section>
      </div>
      <div class={styles.column}>
        <section class={styles.section}>
          <Text variant="h2">{t("Why the middle stays bright")}</Text>
          <Text variant="body">
            {t(
              "When CSS blends colors in RGB, opposite colors like blue and orange go dull halfway. Grabient blends them in OKLCH, a color space made to match how we see color. These are your colors, both ways:"
            )}
          </Text>
          {/* what the words before it say, for a reader who looks */}
          <div class={styles.mix} aria-hidden="true">
            <span>RGB</span>
            <span
              class={styles.band}
              style={{
                background: `linear-gradient(90deg, ${g
                  .shownKeyframes()
                  .map(k => k.hex)
                  .join(", ")})`
              }}
            />
            <span>OKLCH</span>
            <span
              class={styles.band}
              style={{ background: gradientCss(g.shownStops().map(s => s.hex)) }}
            />
          </div>
          <Text variant="body">
            <a class={styles.link} href={about}>
              {t("How Grabient makes smooth gradients")}
            </a>
          </Text>
        </section>
        <section class={styles.section}>
          <Text variant="h2">{t("Use it as a background")}</Text>
          <Text variant="body">
            {t(
              "Paste the CSS on any element and the gradient fills it at every size. For a slide, a wallpaper or a video call, download the PNG: it's 1920 by 1080 pixels."
            )}
          </Text>
        </section>
      </div>
    </div>
  );
}

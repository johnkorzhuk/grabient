/* A palette's page until it is live. The server sends its first screen as the editor draws it (the picture, the strip,
   the name and their presses), and before it, in the same <main>, the static page, for crawlers and for readers without
   JavaScript. A reader with JavaScript never sees that: the script below, which the page carries before the static
   page, marks <html> as booting, and while the mark stands the page's styles hide the static page and show the first
   screen (Editor.module.css, `.boot`), which the editor then takes up in place. The mark says how the side stands, open
   or away as the reader left it (Editor.tsx keeps that choice), and `bare` where the address opens the selection's
   screen, which nothing can draw before the editor. The mark goes when the editor is live, and also when a script
   throws, when a module fails to load or after ten seconds, so a page whose editor cannot come is the static page,
   whole.

   Until the editor is live the browser keeps each press for it, and it answers them as it comes (Solid's replay of a
   click). Two do not wait, since they are what most readers do here and take none of the editor's code: a press on a
   color copies its hex, and a tap on the picture shows its presses. The script answers those itself, and hands over
   what it did as the mark goes. The word it writes on a copied color goes back to the hex by itself, unless the editor
   has given the color another by then. Where the browser refuses it the clipboard (a frame on another site) the color is
   pressed again for the editor, which has another way to it. */

declare global {
  interface Window {
    /** ends the boot, with how many colors were copied while its mark stood: set by the script until then */
    __seedBoot?: () => number;
  }
}

/** The mark on <html> while a palette's page boots. */
export const BOOT_MARK = "data-seed-boot";

/** The script, run as the document is read: on a navigation in the browser it is never drawn. */
export const BOOT_SCRIPT = `(function(r){
var t,v="",n=0,f,x;
function end(){clearTimeout(t);removeEventListener("error",failed,true);removeEventListener("pointerdown",down,true);removeEventListener("click",press,true);r.removeAttribute("${BOOT_MARK}");delete window.__seedBoot;return n}
function failed(e){if(e instanceof ErrorEvent||e.target instanceof HTMLScriptElement&&e.target.type==="module")end()}
function down(e){f=e.pointerType}
function press(e){var a=e.target.closest&&e.target.closest("button,a,[data-picture-stage]");if(!a||x||e.ctrlKey||e.metaKey)return;
var s=a.closest("[data-copied]"),l=s&&a.querySelector("span span");
if(l&&navigator.clipboard){var h=l.textContent;if(h[0]!=="#")return;e.stopImmediatePropagation();navigator.clipboard.writeText(h).then(function(){var w=l.firstChild,c=s.getAttribute("data-copied");n++;w.data=c;setTimeout(function(){if(w.data===c)w.data=h},1100)},function(){x=1;a.click();x=0});return}
if(a.hasAttribute("data-picture-stage")&&(e.pointerType||f)==="touch"){e.stopImmediatePropagation();a.toggleAttribute("data-shown")}}
try{if(localStorage.getItem("grabient-panel")==="0")v="away"}catch(e){}
if(/[?&]selection(=|&|$)/.test(location.search))v="bare";
r.setAttribute("${BOOT_MARK}",v);window.__seedBoot=end;addEventListener("error",failed,true);addEventListener("pointerdown",down,true);addEventListener("click",press,true);t=setTimeout(end,1e4)})(document.documentElement)`;

/** Run as the first screen has been read, before it is painted: the picture leaves room for the name's row and the
    strip under it, and only the browser knows whether the name or the strip took a second line. The page says the same
    of itself once it is live. */
export const FIT_SCRIPT = `(function(m){if(!document.documentElement.hasAttribute("${BOOT_MARK}")||matchMedia("(max-width:900px)").matches)return;var s=m.querySelector("section"),n=s.querySelector("[id]").parentElement,w=m.querySelector('[data-rows="2"]');if(innerHeight>560)m.style.setProperty("--peek",n.getBoundingClientRect().bottom-s.getBoundingClientRect().top+"px");if(w&&w.offsetHeight)m.style.setProperty("--dock-h",w.offsetHeight+"px")})(document.currentScript.parentElement)`;

/** An editor stands, or none will: the mark goes. Returns how many colors were copied while it stood. */
export const endBoot = (): number => window.__seedBoot?.() ?? 0;

/** Whether the page draws the editor's first screen while its code loads, its stops along the screen's foot as the
    editor's will be. False on the server. */
export const booting = (): boolean =>
  typeof document !== "undefined" && document.documentElement.hasAttribute(BOOT_MARK);

/** Runs `then` once the page no longer boots, however its boot ends: at once on a page that is not booting. */
export function afterBoot(then: () => void): void {
  if (!booting()) {
    then();
    return;
  }
  const watch = new MutationObserver(() => {
    if (booting()) return;
    watch.disconnect();
    then();
  });
  watch.observe(document.documentElement, { attributes: true, attributeFilter: [BOOT_MARK] });
}

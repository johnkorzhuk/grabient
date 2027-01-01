/* How deep a reader was in a page the browser loads again: a reload, or a tab a phone let go while its reader was in
   another app. The router keeps the depth of each page by its entry in the history, writes them down as the document is
   left, and its script in every document puts the page back before it is painted. Two things kept a phone's reader from
   their place: a tab let go says nothing as it goes, and a list the server draws is its first page, however many its
   reader had come past. */

/** The router's own record (router-core's scroll-restoration.ts). */
const KEPT = "tsr-scroll-restoration-v1_3";

/** Writes down the depth of the page on screen as it is hidden, which may be the last it is told. Returns the way out. */
export function keepDepth(): () => void {
  const note = () => {
    const key = (history.state as { __TSR_key?: string } | null)?.__TSR_key;
    if (!key || document.visibilityState !== "hidden") return;
    try {
      const kept = JSON.parse(sessionStorage.getItem(KEPT) ?? "{}");
      kept[key] = { ...kept[key], window: { scrollX, scrollY } };
      sessionStorage.setItem(KEPT, JSON.stringify(kept));
    } catch {
      /* a browser that keeps nothing: the page starts at its top */
    }
  };
  document.addEventListener("visibilitychange", note);
  return () => document.removeEventListener("visibilitychange", note);
}

/** Run where a server's list ends, as the document is read: the mark at its end is as tall as the reader's place needs,
    which the page is brought to before it is painted, and the pages that stood there join until they fill it (feed.ts).
    No browser holds on to what it shows from then on: it would follow the list's end as that moves. A list that is live
    keeps it so for as long as it stands (app/anchor.ts). */
export const DEEP_SCRIPT = `(function(p){try{var m=p.querySelector("[data-mark]"),y=JSON.parse(sessionStorage.getItem("${KEPT}"))[history.state.__TSR_key].window.scrollY,h=y+innerHeight-scrollY-m.getBoundingClientRect().top;if(h>0&&m.nextElementSibling.querySelector("a[href]")){m.style.height=h+"px";document.documentElement.style.overflowAnchor="none";scrollTo(0,y)}}catch(e){}})(document.currentScript.parentElement)`;

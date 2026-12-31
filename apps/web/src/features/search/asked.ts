/* A search is made a moment after it is asked for: the code that reads its words may be on its way, and on a list of
   collections a title typed out is looked up first. The reader may have moved on by then: searched other words, or gone
   to another page, which a late search would land on. */

let turns = 0;
/* the words searched last: an address that has come to say them is that search landing, and nobody moving on */
let landing: string | undefined;
const here = () => {
  const asked = new URLSearchParams(location.search);
  return {
    page: `${location.pathname} ${asked.has("selection")}`,
    words: asked.get("q") ?? ""
  };
};

/** A search asked for here and now. What it returns says, any time after, whether its reader still wants it. */
export function askSearch(): () => boolean {
  const turn = ++turns;
  const { page, words } = here();
  return () => {
    const now = here();
    return turn === turns && now.page === page && (now.words === words || now.words === landing);
  };
}
/** The words are searched, and the address comes to say them. */
export const searched = (words: string): void => {
  landing = words;
};

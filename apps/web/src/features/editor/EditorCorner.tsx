import { createSignal, onSettled, Show } from "solid-js";
import type { SeedPage } from "./address.ts";
import { Corner, type Home } from "./Corner.tsx";

/* The header's corner on a palette's page, which the frame draws outside the page. The page's editor is the palette's
   one home, so the corner reads and writes that while one is open, and says what the address does before: the header is
   whole from the first paint, and nothing in it moves as the editor comes. Written only in the browser. */
const [home, setHome] = createSignal<Home | null>(null);

/** The calling page's editor is what the corner holds from when it has settled until it unmounts. */
export function holdCorner(own: Home) {
  onSettled(() => {
    setHome(own);
    return () => setHome(now => (now === own ? null : now));
  });
}

/** Whether an editor is open: the page then pins its stops along the foot of the screen. */
export const editing = (): boolean => home() !== null;

/** The corner the route names for the frame. */
export function EditorCorner(props: { page?: SeedPage }) {
  return (
    <Show when={home() ?? props.page}>
      <Corner home={home()} page={props.page} />
    </Show>
  );
}

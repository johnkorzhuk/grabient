/* The one card a finger has opened, by its picture: a tap on another card's picture moves it there, a press anywhere off
   the card closes it. Its line belongs to the card: the name's tooltip, the thumbs and an owner's press that writes the
   name are there. A touch screen leaves its hover on whatever it tapped last, so a finger opens the corners by this mark
   alone. */
let opened: HTMLElement | null = null;
let listening = false;

/** Opens a card's corners, or closes them where they stand open. */
export function openCorners(art: HTMLElement): void {
  if (!listening) {
    listening = true;
    document.addEventListener(
      "pointerdown",
      e => {
        if (opened && !opened.parentElement?.contains(e.target as Node)) {
          delete opened.dataset.open;
          opened = null;
        }
      },
      true
    );
  }
  const again = opened === art;
  if (opened) delete opened.dataset.open;
  opened = again ? null : art;
  if (opened) opened.dataset.open = "";
}

/** Whether a card's corners stand open. */
export const cornersOf = (card: HTMLElement): boolean => !!opened && card.contains(opened);

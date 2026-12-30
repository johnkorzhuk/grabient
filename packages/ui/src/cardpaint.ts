import styles from "./PaletteCard.module.css";

/** Paints a card's picture anew where it stands, whoever drew the card (PaletteCard, or the server as plain markup): its
    background, and the grain over it as the layer of its own that the card gives it. */
export function paintCard(
  picture: HTMLElement,
  background: string,
  grain?: { image: string; opacity: number }
): void {
  picture.style.background = background;
  const layer = picture.querySelector<HTMLElement>(`:scope > .${CSS.escape(styles.grain)}`);
  if (!grain) {
    layer?.remove();
    return;
  }
  const over = layer ?? document.createElement("span");
  over.style.opacity = String(grain.opacity);
  if (layer) return;
  over.className = styles.grain;
  over.style.backgroundImage = grain.image;
  over.setAttribute("aria-hidden", "true");
  picture.append(over);
}

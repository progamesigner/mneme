// Keeps the card at the top of the screen in place when the width changes (a phone or tablet turning):
// the layout above it reflows, and scroll anchoring alone lets it drift by a screen or more.
// Leaf cards only: a container such as .panels reflows inside itself, so anchoring on it moves the card in view.
const CARDS = ".panels > *, .main > :not(.panels), main > section";

function topCard(): { el: Element; offset: number } | undefined {
  // The card under a point a third down the screen, below any sticky bar.
  const el = document
    .elementFromPoint(innerWidth / 2, innerHeight / 3)
    ?.closest(CARDS);
  return el ? { el, offset: el.getBoundingClientRect().top } : undefined;
}

export function keepAnchorOnResize(): () => void {
  let anchor = topCard();
  let width = innerWidth;
  const onScroll = () => {
    anchor = topCard();
  };
  const onResize = () => {
    if (innerWidth === width) return;
    width = innerWidth;
    const a = anchor;
    if (!a?.el.isConnected) return;
    const top = a.el.getBoundingClientRect().top;
    scrollBy({ top: top - a.offset, behavior: "instant" });
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onResize);
  return () => {
    removeEventListener("scroll", onScroll);
    removeEventListener("resize", onResize);
  };
}

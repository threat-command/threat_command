// The page wears its game (plan 6, Q1; solar.io, 2026-10-23: 2050 is orange): `data-game` on <html> picks the game's role colours in mod.css, and the tab's icon is
// redrawn in that game's accent, read back from the same tokens so the stylesheet stays the one place the colours live.

/** The tab icon: Forge's "M" in a rounded tile of `fill`, the letter drawn in `ink`. */
export function faviconHref(fill: string, ink: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><rect width='16' height='16' rx='3' fill='${fill}'/><path d='M4 11.5V4.5l4 4 4-4v7' stroke='${ink}' stroke-width='1.7' fill='none' stroke-linejoin='round'/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Marks the page with its game and gives the tab icon the game's accent (left as mod.html draws it when the tokens cannot be read). */
export function wearGame(doc: Document, game: string): void {
  const root = doc.documentElement;
  root.dataset.game = game;
  const css = getComputedStyle(root);
  const fill = css.getPropertyValue('--md-accent').trim();
  const ink = css.getPropertyValue('--md-accent-ink').trim();
  const link = doc.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (link !== null && fill !== '' && ink !== '') link.href = faviconHref(fill, ink);
}

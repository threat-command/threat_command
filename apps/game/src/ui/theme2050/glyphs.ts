// The 2050 theme's own symbols (WP-4F, TP-D6: no Zero Hour art): the command glyphs a button without a unit render draws (rally, sell, an upgrade ...), and one emblem per faction.
// Drawn on the editor's 24 x 24 grid with its 1.75 stroke, so they sit beside the editor's icons (editor/ui/icons.ts) as one set. Path data only here; `glyphSvg` makes the DOM node.

/** Command glyphs: `d` is stroked, `fill` is filled. */
export const GLYPHS = {
  rally: { d: 'M6 21V4 M6 4.5h10.5l-2.4 3.7 2.4 3.8H6', fill: '' },
  sell: { d: 'M12 3v18 M16.5 6.5c-.8-1.4-2.5-2.3-4.5-2.3-2.6 0-4.5 1.5-4.5 3.6 0 4.9 9.4 2.7 9.4 7.8 0 2.2-2 3.8-4.9 3.8-2.2 0-4-1-4.9-2.6', fill: '' },
  upgrade: { d: 'M12 20V8 M7 12.5l5-5 5 5 M5 4h14', fill: '' },
  stop: { d: 'M8.4 3.5h7.2l5 5v7.2l-5 5H8.4l-5-5V8.5z M9 9l6 6 M15 9l-6 6', fill: '' },
  /** Guard: a shield with an inner rim, an outline and an inner mark as Stop's octagon and cross are. */
  guard: { d: 'M12 3.2l7.5 3v5.6c0 4.4-3.1 7.9-7.5 9.2-4.4-1.3-7.5-4.8-7.5-9.2V6.2z M12 7.4l4 1.6v3c0 2.4-1.7 4.3-4 5-2.3-.7-4-2.6-4-5V9z', fill: '' },
  /** Guard Area: the ground ring seen from above (four arcs, open at the diagonals) round a small shield. */
  guardArea: { d: 'M19.7 6.61A9.4 9.4 0 0 1 19.7 17.39 M17.39 19.7A9.4 9.4 0 0 1 6.61 19.7 M4.3 17.39A9.4 9.4 0 0 1 4.3 6.61 M6.61 4.3A9.4 9.4 0 0 1 17.39 4.3 M12 6.9l4.1 1.6v3.1c0 2.5-1.7 4.3-4.1 5.1-2.4-.8-4.1-2.6-4.1-5.1V8.5z', fill: '' },
  attackMove: { d: 'M4 20l8-8 M12 12l8-8 M14.5 4H20v5.5 M4 4l5 5 M15 15l5 5', fill: '' },
  evacuate: { d: 'M10 4H5v16h5 M13 8l4 4-4 4 M17 12H8.5', fill: '' },
  power: { d: 'M13 2.8L5.5 13.4h5.6L10.2 21.2l7.8-11h-5.7z', fill: '' },
  science: { d: 'M12 3l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L12 16.4l-5.3 2.9 1.1-5.9-4.4-4.1 6-.8z', fill: '' },
  structure: { d: 'M3 20.5h18 M5 20.5V10l7-5 7 5v10.5 M9.5 20.5v-6h5v6', fill: '' },
  unit: { d: `M12 4a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 1 0 12 4 M5 20.5c.6-4.2 3.3-6.6 7-6.6s6.4 2.4 7 6.6`, fill: '' },
  /** The default groups (with skirmish for military, unit for infantry and supply for gatherers): a hammer, a jet from above, and a tank from the side. */
  build: { d: 'M13.1 3.6l7.3 7.3-2.7 2.7-7.3-7.3z M12.4 8.3L4 16.7a2.3 2.3 0 0 0 3.3 3.3l8.4-8.4', fill: '' },
  aircraft: { d: 'M12 2.8c1.1 1.2 1.6 2.8 1.6 4.8v2.7l7 5v2.4l-7-2v3l2.3 1.7v1.4L12 21l-3.9.8v-1.4l2.3-1.7v-3l-7 2v-2.4l7-5V7.6c0-2 .5-3.6 1.6-4.8z', fill: '' },
  vehicle: { d: 'M5.2 14.5h13.6a2.8 2.8 0 0 1 0 5.6H5.2a2.8 2.8 0 0 1 0-5.6z M6.4 14.5l1.3-4.9h6.6l1.7 4.9 M14.7 11.2l6.8-2.4', fill: '' },
  supply: { d: 'M3.5 8.5L12 4l8.5 4.5v7L12 20l-8.5-4.5z M3.5 8.5L12 13l8.5-4.5 M12 13v7', fill: '' },
  menu: { d: 'M4 7h16 M4 12h16 M4 17h16', fill: '' },
  resume: { d: '', fill: 'M7 4.5v15l12.5-7.5z' },
  /** Paused: the two bars, beside the Escape menu's heading (Resume's triangle is under it). */
  pause: { d: '', fill: 'M6 3.5h4.5v17H6z M13.5 3.5H18v17h-4.5z' },
  restart: { d: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5 M4.5 3.8v4.6h4.6', fill: '' },
  exit: { d: 'M14 4h5v16h-5 M10 8l-4 4 4 4 M6 12h10', fill: '' },
  /** Surrender (the Escape menu): a white flag on its pole, waving; Rally's pennant is a triangle. */
  surrender: { d: 'M6 21V3.5 M6 4.5c2.2-1.3 4.3-1.3 6.5 0s4.3 1.3 6.5 0v8.2c-2.2 1.3-4.3 1.3-6.5 0s-4.3-1.3-6.5 0', fill: '' },
  options: { d: 'M4 7h9 M17 7h3 M4 17h3 M11 17h9 M15 4.5v5 M9 14.5v5', fill: '' },
  editor: { d: 'M3 20h18 M4 20l5-9 3.5 4.5L15 12l5 8 M15.5 3.5l3 3-6 6h-3v-3z', fill: '' },
  credits: { d: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18 M12 11v6 M12 7.4v.2', fill: '' },
  door: { d: 'M5 21V3h11v18 M16 6h3v15 M12.5 12v.2 M3 21h18', fill: '' },
  skirmish: { d: 'M4.5 4.5l11 11 M3.5 13l7.5 7.5 M14 20l6-6 M19.5 4.5l-11 11 M20.5 13L13 20.5 M10 20l-6-6', fill: '' },
  dice: { d: 'M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5', fill: 'M8.5 7a1.5 1.5 0 1 0 0 .01z M15.5 7a1.5 1.5 0 1 0 0 .01z M12 12a1.5 1.5 0 1 0 0 .01z M8.5 17a1.5 1.5 0 1 0 0 .01z M15.5 17a1.5 1.5 0 1 0 0 .01z' },
  back: { d: 'M15 5l-7 7 7 7', fill: '' },
  /** Save and load: an arrow into a tray, and out of it. */
  save: { d: 'M12 3.5v10.5 M7.5 9.5L12 14l4.5-4.5 M4 15.5v4.5h16v-4.5', fill: '' },
  load: { d: 'M12 14V3.5 M7.5 8L12 3.5 16.5 8 M4 15.5v4.5h16v-4.5', fill: '' },
  /** The hack picker's targets (with power, supply and sell for cash): a factory under its chimney, a tower with its parapet, a radar scope with its sweep. */
  production: { d: 'M3 20.5h18.5 M4.5 20.5V12l4.5-3v3l4.5-3v3L18 9V4h2.5v16.5 M9.5 20.5v-4h3.5v4', fill: '' },
  defences: { d: 'M5.5 20.5h13 M7 20.5V10.5h10v10 M6 10.5V5h2.5v2.2h2.2V5h2.6v2.2h2.2V5H18v5.5 M10.5 20.5v-4a1.5 1.5 0 0 1 3 0v4', fill: '' },
  radar: { d: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0 M7.7 12a4.3 4.3 0 1 0 8.6 0a4.3 4.3 0 1 0-8.6 0 M12 12l6-6', fill: 'M12 10.6a1.4 1.4 0 1 0 0 2.8a1.4 1.4 0 1 0 0-2.8z' },
  close: { d: 'M6.5 6.5l11 11 M17.5 6.5l-11 11', fill: '' },
  /** The Field Manual: an open book. */
  manual: { d: 'M12 6.6C9.8 5 7.2 4.5 3.8 4.6v13.2c3.4-.1 6 .4 8.2 2 2.2-1.6 4.8-2.1 8.2-2V4.6c-3.4-.1-6 .4-8.2 2z M12 6.6v13.2', fill: '' },
  next: { d: 'M9 5l7 7-7 7', fill: '' },
} as const satisfies Record<string, { d: string; fill: string }>;

export type GlyphName = keyof typeof GLYPHS;

/**
 * One emblem per faction, filled: Argent a delta (precision, air power), Kiln an anvil on its block (industry, mass), Fray three torn strips (a scavenged, decentralised force), Null Directive an armour plate with one optic slit, and a
 * shuffle for a side drawn at random.
 */
export const EMBLEMS = {
  argent: { d: '', fill: 'M12 2.5L22 20.5h-6.1L12 13.4l-3.9 7.1H2z M12 16.2l1.6 2.9h-3.2z' },
  kiln: { d: '', fill: 'M2.5 6h19l-1.6 4.2c-1.6.5-3.5.8-5.4.8v2.3h3.7v5.2H5.8V13.3h3.7V11c-2.6 0-5.1-.6-7-1.6z' },
  fray: { d: '', fill: 'M4 20.5L9.2 3.5h3.1L7.6 20.5z M10.2 20.5l3.6-12.2h3.1l-3.5 12.2z M16.3 20.5l2-7h3.2l-2 7z' },
  // Null Directive: a pointed armour plate (a gunmetal chest plate with a notched crown) with the faction's one horizontal optic slit cut out, and a whip antenna above it
  'null-directive': { d: '', fill: 'M3 5h6.2l1.3-1.6h3L14.8 5H21l-1.8 9.4L12 21.5l-7.2-7.1z M6.6 9.6v2h10.8v-2z' },
  random: { d: 'M3.5 7h3.8c4.8 0 4.6 10 9.4 10h3.8 M3.5 17h3.8c1.8 0 2.8-1.4 3.6-3.1 M13.6 9.9C14.4 8.3 15.3 7 17 7h3.6 M17.8 4.2L20.6 7l-2.8 2.8 M17.8 14.2l2.8 2.8-2.8 2.8', fill: '' },
} as const satisfies Record<string, { d: string; fill: string }>;

export type EmblemName = keyof typeof EMBLEMS;

const NS = 'http://www.w3.org/2000/svg';

/** An inline SVG of a glyph or an emblem, in the text colour; decorative (hidden from screen readers) unless the caller labels it. */
export function glyphSvg(spec: { d: string; fill: string }, size: number | string = 20, cls = 'sh-glyph'): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  if (spec.d !== '') {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', spec.d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', 'currentColor');
    p.setAttribute('stroke-width', '1.75');
    p.setAttribute('stroke-linecap', 'round');
    p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
  }
  if (spec.fill !== '') {
    const f = document.createElementNS(NS, 'path');
    f.setAttribute('d', spec.fill);
    f.setAttribute('fill', 'currentColor');
    svg.append(f);
  }
  return svg;
}

export const glyph = (name: GlyphName, size: number | string = 20): SVGSVGElement => glyphSvg(GLYPHS[name], size);
export const emblem = (name: EmblemName, size: number | string = 20): SVGSVGElement => glyphSvg(EMBLEMS[name], size, `sh-emblem sh-emblem--${name}`);

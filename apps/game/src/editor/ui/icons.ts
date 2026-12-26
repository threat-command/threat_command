// The editor's icons (MK-9): one set drawn for it on a 24 x 24 grid, 1.75 strokes, round ends, in the text colour. Our own paths: no icon font, no Zero Hour art (TP-D6).
const c = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** `d` is stroked; `fill` is filled. */
export const ICONS = {
  // sections
  select: { d: 'M5 3.5l13 7.2-5.6 1.6-2.4 5.6z M12.4 12.3l4.8 4.8' },
  terrain: { d: 'M2.5 19.5h19 M3.5 19.5l5.5-9 3.5 5 2.5-3.5 5 7.5' },
  paint: { d: 'M15 4.5l4.5 4.5-7.5 7.5-4.5-4.5z M7.5 12c-2.5.3-3.8 2-3.8 4.4 0 1.2-.6 2.3-1.7 2.9 3.6.9 7.6-.3 8.3-3.5' },
  objects: { d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9' },
  routes: { d: 'M7 21l3-18 M17 21l-3-18 M12 5.5v2 M12 11v2 M12 16.5v2' },
  players: { d: 'M6 21V4 M6 4h11l-2.2 4 2.2 4H6' },
  ai: { d: `${c(6, 18, 2.2)} ${c(18, 6, 2.2)} M8 16.5c4-1 4-8 8-9 M3 6h5 M16 18h5` },
  // terrain
  raise: { d: 'M2.5 20h19 M4 20c2.5-5 5-7.2 8-7.2s5.5 2.2 8 7.2 M12 3v6.5 M9 5.8L12 3l3 2.8' },
  lower: { d: 'M2.5 11h4c2 0 3 8 5.5 8s3.5-8 5.5-8h4 M12 2.5v7 M9 6.8l3 2.7 3-2.7' },
  smooth: { d: 'M3 9.5c3-3.3 6-3.3 9 0s6 3.3 9 0 M3 16c3-1.3 6-1.3 9 0s6 1.3 9 0' },
  flatten: { d: 'M2.5 19.5h19 M4.5 19.5l4-7.5h7l4 7.5 M3 12h18' },
  plateau: { d: 'M2.5 19.5h4v-4.5h5v-4.5h5V6h5' },
  noise: { d: 'M2.5 16l3-6 3 7 3.5-10 3 9 3-6 3.5 5' },
  ramp: { d: 'M3 19.5h18V7.5z M14 15.5h3.5v-3.5' },
  eyedropper: { d: 'M14.5 4.5l5 5-2 2-5-5z M12.5 8.5l-7.5 7.5-.5 3.5 3.5-.5 7.5-7.5' },
  block: { d: `${c(12, 12, 8.5)} M6 6l12 12` },
  open: { d: `${c(12, 12, 8.5)} M8.2 12.4l2.6 2.6 5-5.2` },
  clear: { d: 'M4 15l8.5-8.5 6 6-6.5 6.5H8z M13 19h8' },
  // paint
  fill: { d: 'M4.5 11l7-7 7 7-7 7z M4.5 11h14 M19.5 15.5c1 1.4 1.8 2.6 1.8 3.5a1.8 1.8 0 0 1-3.6 0c0-.9.8-2.1 1.8-3.5z' },
  replace: { d: 'M4 8h13.5 M14.5 4.8L17.8 8l-3.3 3.2 M20 16H6.5 M9.5 12.8L6.2 16l3.3 3.2' },
  autopaint: { d: 'M12 3l9 5-9 5-9-5z M3 12.5l9 5 9-5 M3 16.5l9 5 9-5' },
  // objects
  place: { d: 'M12 3.5l7 4v8l-7 4-7-4v-8z M5 7.5l7 4 7-4 M12 11.5v8' },
  move: { d: 'M12 3v18 M3 12h18 M9 5.8L12 3l3 2.8 M9 18.2l3 2.8 3-2.8 M5.8 9L3 12l2.8 3 M18.2 9L21 12l-2.8 3' },
  rotate: { d: 'M20 12a8 8 0 1 1-2.4-5.7 M20 3.5v5h-5' },
  duplicate: { d: 'M9 9h11v11H9z M15 9V4H4v11h5' },
  delete: { d: 'M4 7h16 M9.5 7V4.5h5V7 M6 7l1 13h10l1-13 M10 11v5.5 M14 11v5.5' },
  scatter: { d: '', fill: `${c(6, 7, 1.7)} ${c(14, 5, 1.7)} ${c(19, 11.5, 1.7)} ${c(10, 13, 1.7)} ${c(16, 18.5, 1.7)} ${c(5.5, 18.5, 1.7)}` },
  erase: { d: `${c(12, 12, 8.5)} M9 9l6 6 M15 9l-6 6` },
  // roads and water
  road: { d: 'M7 21l3-18 M17 21l-3-18 M12 5.5v2 M12 11v2 M12 16.5v2' },
  bridge: { d: 'M2 9h20 M4.5 19.5a7.5 7.5 0 0 1 15 0 M4.5 9v10.5 M19.5 9v10.5 M9 9v4 M15 9v4' },
  pond: { d: 'M12 3c3.2 4.2 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.8-6.8 6-11z' },
  river: { d: 'M3 8c2-2 4-2 6 0s4 2 6 0 4-2 6 0 M3 13.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0 M3 19c2-2 4-2 6 0s4 2 6 0 4-2 6 0' },
  flood: { d: 'M3 15.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0 M3 20.5h18 M12 3v8 M9 8.2l3 2.8 3-2.8' },
  // players and supplies
  startAdd: { d: 'M5 21V4 M5 4h10l-2 3.6L15 11H5 M18.5 14.5v6 M15.5 17.5h6' },
  startMove: { d: 'M5 21V4 M5 4h10l-2 3.6L15 11H5 M14.5 18h7 M19 15.5l2.5 2.5-2.5 2.5' },
  startRemove: { d: 'M5 21V4 M5 4h10l-2 3.6L15 11H5 M15.5 17.5h6' },
  team: { d: 'M4 21V5h7l-1.6 3 1.6 3H4 M13 21V9h7l-1.6 3 1.6 3h-7' },
  supply: { d: 'M3.5 10h17v10h-17z M3.5 14h17 M8 10V5.5h8V10 M10.5 17h3' },
  tech: { d: `M12 11v10 M8 21h8 ${c(12, 9, 2)} M7.5 4.5a6.5 6.5 0 0 0 0 9 M16.5 4.5a6.5 6.5 0 0 1 0 9` },
  // AI
  waypointAdd: { d: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z M12 7v6 M9 10h6' },
  waypointMove: { d: `M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z ${c(12, 10, 2.2)}` },
  waypointRemove: { d: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z M9 10h6' },
  area: { d: 'M4 8.5l7-5 9 6-3 10.5H6.5z' },
  lane: { d: `${c(5, 19, 2)} ${c(19, 5, 2)} M7 19c6 0 4-14 10-14` },
  // interface
  undo: { d: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11' },
  redo: { d: 'M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13' },
  save: { d: 'M12 3.5v11 M7.5 10l4.5 4.5 4.5-4.5 M4 16.5V20h16v-3.5' },
  play: { d: 'M7 4.5l12.5 7.5L7 19.5z' },
  library: { d: 'M3.5 3.5h7v7h-7z M13.5 3.5h7v7h-7z M3.5 13.5h7v7h-7z M13.5 13.5h7v7h-7z' },
  generate: { d: 'M4 4h16v16H4z', fill: `${c(8.5, 8.5, 1.6)} ${c(15.5, 8.5, 1.6)} ${c(12, 12, 1.6)} ${c(8.5, 15.5, 1.6)} ${c(15.5, 15.5, 1.6)}` },
  dice: { d: 'M4 4h16v16H4z', fill: `${c(8.5, 8.5, 1.6)} ${c(15.5, 15.5, 1.6)} ${c(12, 12, 1.6)}` },
  check: { d: 'M12 3l7.5 3v5.5c0 4.6-3.1 8.2-7.5 9.5-4.4-1.3-7.5-4.9-7.5-9.5V6z M8.5 12l2.5 2.5 4.5-5' },
  warning: { d: 'M12 3.5l9.5 16.5h-19z M12 10v4.5 M12 17.3v.2' },
  error: { d: `${c(12, 12, 9)} M12 7.5v5.5 M12 16.3v.2` },
  ok: { d: `${c(12, 12, 9)} M8 12.3l2.8 2.8 5.2-5.4` },
  locate: { d: `${c(12, 12, 6.5)} M12 2.5v4 M12 17.5v4 M2.5 12h4 M17.5 12h4` },
  grid: { d: 'M4 4h16v16H4z M4 9.3h16 M4 14.7h16 M9.3 4v16 M14.7 4v16' },
  layers: { d: 'M12 3.5l9 5-9 5-9-5z M3 13l9 5 9-5' },
  eye: { d: `M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z ${c(12, 12, 2.8)}` },
  path: { d: `${c(5, 18.5, 2)} ${c(19, 5.5, 2)} M7 18.5h5a3 3 0 0 0 0-6h-1a3 3 0 0 1 0-6h6` },
  symmetry: { d: 'M12 3v18 M9 6.5L4 12l5 5.5z M15 6.5l5 5.5-5 5.5z' },
  close: { d: 'M6 6l12 12 M18 6L6 18' },
  chevronDown: { d: 'M6 9.5l6 6 6-6' },
  chevronRight: { d: 'M9.5 6l6 6-6 6' },
  more: { d: '', fill: `${c(5.5, 12, 1.7)} ${c(12, 12, 1.7)} ${c(18.5, 12, 1.7)}` },
  plus: { d: 'M12 5v14 M5 12h14' },
  minus: { d: 'M5 12h14' },
  pencil: { d: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z M14 7l3.5 3.5' },
  copy: { d: 'M9 9h11v11H9z M15 9V4H4v11h5' },
  upload: { d: 'M12 15.5V3.5 M7.5 8l4.5-4.5L16.5 8 M4 16.5V20h16v-3.5' },
  download: { d: 'M12 3.5v12 M7.5 11l4.5 4.5 4.5-4.5 M4 16.5V20h16v-3.5' },
  restore: { d: 'M4 12a8 8 0 1 0 2.4-5.7 M4 3.5v5h5' },
  trash: { d: 'M4 7h16 M9.5 7V4.5h5V7 M6 7l1 13h10l1-13' },
  sun: { d: `${c(12, 12, 4)} M12 2.5v2.2 M12 19.3v2.2 M2.5 12h2.2 M19.3 12h2.2 M5.3 5.3l1.6 1.6 M17.1 17.1l1.6 1.6 M5.3 18.7l1.6-1.6 M17.1 6.9l1.6-1.6` },
  moon: { d: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z' },
  door: { d: 'M13 3.5h6.5v17H13 M9.5 8l-4 4 4 4 M5.5 12H15' },
  keyboard: { d: 'M3 6h18v12H3z M7 10h.01 M11 10h.01 M15 10h.01 M7 14h10' },
  external: { d: 'M13.5 4h6.5v6.5 M20 4l-9 9 M17.5 14v5.5h-13v-13H10' },
  info: { d: `${c(12, 12, 9)} M12 11v5.5 M12 7.7v.2` },
  search: { d: `${c(10.5, 10.5, 6.5)} M15.3 15.3L20.5 20.5` },
  pause: { d: 'M8 5v14 M16 5v14' },
  revert: { d: 'M4 12a8 8 0 1 0 2.4-5.7 M4 3.5v5h5' },
} as const satisfies Record<string, { d: string; fill?: string }>;

export type IconName = keyof typeof ICONS;

const NS = 'http://www.w3.org/2000/svg';

/** An inline SVG icon; decorative (hidden from screen readers) unless the caller labels its button. */
export function icon(name: IconName, size = 18): SVGSVGElement {
  const spec: { d: string; fill?: string } = ICONS[name];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ed-icon');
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
  if (spec.fill !== undefined) {
    const f = document.createElementNS(NS, 'path');
    f.setAttribute('d', spec.fill);
    f.setAttribute('fill', 'currentColor');
    svg.append(f);
  }
  return svg;
}

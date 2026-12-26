// Small inline SVG icons (24-unit grid, stroked with currentColor), so the page needs no icon font or package.
const P: Record<string, string> = {
  play: '<path d="M7 4.5v15l12.5-7.5z"/>',
  pause: '<path d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z"/>',
  star: '<path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  filter: '<path d="M4 5h16l-6.2 7.4V19l-3.6-1.8v-4.8z"/>',
  inspect: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M14.5 4.5v15"/>',
  download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/>',
  undo: '<path d="M9 14L4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 010 11h-3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  triage: '<path d="M4 6h10M4 12h7M4 18h10"/><path d="M15.5 10l5 3-5 3z"/>',
  list: '<path d="M8 6.5h12M8 12h12M8 17.5h12"/><circle cx="4.5" cy="6.5" r=".6"/><circle cx="4.5" cy="12" r=".6"/><circle cx="4.5" cy="17.5" r=".6"/>',
  move: '<path d="M4 12h13M13 7l5 5-5 5"/><path d="M4 5v14"/>',
  skip: '<path d="M6 5l9 7-9 7z"/><path d="M18 5v14"/>',
  back: '<path d="M18 5l-9 7 9 7z"/><path d="M6 5v14"/>',
  tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.2"/>',
  density: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M2.5 12H5M19 12h2.5M4.6 19.4l1.8-1.8M17.6 6.4l1.8-1.8"/>',
  moon: '<path d="M19.5 14.5A8 8 0 019.5 4.5a8 8 0 1010 10z"/>',
  link: '<path d="M10 14l4-4"/><path d="M8.5 11.5l-2 2a3.5 3.5 0 005 5l2-2M15.5 12.5l2-2a3.5 3.5 0 00-5-5l-2 2"/>',
  agree: '<path d="M4 12.5l4.5 4.5L18 7.5"/><path d="M13 17l1.5 1.5L21 12"/>',
  replay: '<path d="M4.5 12a7.5 7.5 0 107.5-7.5H8"/><path d="M10.5 1.5L7.5 4.5l3 3"/>',
};
const FILLED = new Set(['play', 'pause']);

export function icon(name: keyof typeof P | string, cls = ''): string {
  const body = P[name] ?? '';
  const filled = FILLED.has(name) ? ' fill' : '';
  return `<svg class="i${filled}${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

export function starIcon(on: boolean): string {
  return `<svg class="i${on ? ' fill' : ''}" viewBox="0 0 24 24" aria-hidden="true">${P.star}</svg>`;
}

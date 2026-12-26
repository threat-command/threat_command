// The mod app's icons: our own paths on a 24 x 24 grid, 1.75 strokes, round ends, in the text colour (the editor's convention, TP-D6: no icon font, no
// outside art). They stand where Forge's handoff put unicode placeholders and its live app puts lucide icons.
const c = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** `d` is stroked; `fill` is filled. */
export const ICONS = {
  editor: { d: 'M4 5h16v14H4z M4 10h16 M4 14.5h16 M9.5 5v14' },
  profiles: { d: 'M12 3.5l8.5 4.5-8.5 4.5L3.5 8z M3.5 12l8.5 4.5 8.5-4.5 M3.5 16l8.5 4.5 8.5-4.5' },
  import: { d: 'M12 15V4 M7.5 8.5L12 4l4.5 4.5 M4 14.5V20h16v-5.5' },
  export: { d: 'M12 4v11 M7.5 10.5L12 15l4.5-4.5 M4 14.5V20h16v-5.5' },
  history: { d: `${c(12, 12, 8.5)} M12 7.5V12l3 2` },
  star: { d: 'M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.7l-5.1 2.7 1-5.6-4.1-4 5.7-.8z' },
  settings: { d: `M4 7h9 M17 7h3 M4 17h3 M11 17h9 ${c(15, 7, 2)} ${c(9, 17, 2)}` },
  search: { d: `${c(10.5, 10.5, 6)} M15 15l5 5` },
  filter: { d: 'M4 5h16l-6.2 7.5V19L10.2 17v-4.5z' },
  bulk: { d: 'M13 3L5 13.5h6L10 21l8-10.5h-6z' },
  columns: { d: 'M4 5h16v14H4z M9.5 5v14 M14.5 5v14' },
  density: { d: 'M4 6.5h16 M4 12h16 M4 17.5h16' },
  inspect: { d: 'M4 5h16v14H4z M14.5 5v14' },
  undo: { d: 'M9 14L4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11' },
  redo: { d: 'M15 14l5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13' },
  reset: { d: 'M4 12a8 8 0 1 0 2.4-5.7 M4 4.5v5h5' },
  back: { d: 'M19.5 12H5 M11 6l-6 6 6 6' },
  close: { d: 'M6 6l12 12 M18 6L6 18' },
  check: { d: 'M5 12.5l4.5 4.5L19 7' },
  chevronDown: { d: 'M6 9l6 6 6-6' },
  chevronRight: { d: 'M9 6l6 6-6 6' },
  more: { d: '', fill: `${c(5.5, 12, 1.6)} ${c(12, 12, 1.6)} ${c(18.5, 12, 1.6)}` },
  plus: { d: 'M12 5v14 M5 12h14' },
  copy: { d: 'M9 9h10.5v11H9z M5 15V4h10.5' },
  trash: { d: 'M4 7h16 M9 7V4.5h6V7 M6.5 7l1 12.5h9l1-12.5' },
  pencil: { d: 'M4.5 19.5l1-4.5L16 4.5l3.5 3.5L9 18.5z M13.5 7l3.5 3.5' },
  warning: { d: 'M12 4l9 15.5H3z M12 10v4.5 M12 17.2v.3' },
  template: { d: 'M6.5 4h11v16l-5.5-3.8L6.5 20z' },
  menu: { d: 'M4 6.5h16 M4 12h16 M4 17.5h16' },
  file: { d: 'M6 3.5h8l4 4V20.5H6z M14 3.5v4h4' },
  restart: { d: 'M19 12a7 7 0 1 1-2.1-5 M19 4.5v4h-4' },
  play: { d: 'M7 5l11 7-11 7z' },
  game: { d: `M6 9h12a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-2a3 3 0 0 1 3-3z M7.5 11.5v3 M6 13h3 M15.5 12.5v.1 M17.5 14.5v.1` },
  vanilla: { d: `${c(12, 12, 8.5)} M8.5 12h7` },
  link: { d: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6' },
} satisfies Record<string, { d: string; fill?: string }>;

export type IconName = keyof typeof ICONS;

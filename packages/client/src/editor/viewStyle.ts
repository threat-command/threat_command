// The colours of the editor's 3D view (docs/plans/maps-2050.md 5.3, MK-9): markers, the brush decal and tool preview, the selection, the AI's paths, the findings and the ground
// overlays. The screens own the look: they read these from their theme (CSS custom properties) and hand them to the view, so a theme restyles the 3D view with the panels. No Babylon
// here, so Node tests cover the parsing and the defaults.

export interface EditorViewStyle {
  /** The brush decal and its half-strength ring. */
  brush: string;
  /** A polyline, ramp or ghost being drawn. */
  preview: string;
  selection: string;
  /** Objects by role. */
  supply: string; tech: string; prop: string; other: string;
  /** The AI's derived paths by role, a path or area taken by hand (locked), the derived areas and the stored lanes. */
  pathCenter: string; pathFlank: string; pathBackdoor: string; locked: string; area: string; lane: string;
  road: string; bridge: string; water: string;
  /** Analyser findings on the ground. */
  error: string; warning: string;
  grid: string; symmetry: string;
  /** Ground overlays: derived cliffs, painted impassable, painted passable, ground a structure cannot stand on. */
  passCliff: string; passBlock: string; passOpen: string; unbuildable: string;
  /** How strongly the ground overlays tint the ground, 0..1. */
  overlayAlpha: number;
  /** Player colours by start (index 0 is start 1). */
  players: string[];
}

/**
 * The defaults: chosen to read on the generic temperate ground (greens and browns) from the default camera. Player colours follow the game's own colour list in the order the
 * editor gives them to starts (blue, red, green, gold, purple, cyan, orange, pink), so a start looks the same in the editor and in a test game.
 */
export const DEFAULT_VIEW_STYLE: Readonly<EditorViewStyle> = {
  brush: '#f6f2ea', preview: '#5cc8dc', selection: '#5cc8dc',
  supply: '#f0b43c', tech: '#b48ce6', prop: '#8aa274', other: '#aaa498',
  pathCenter: '#5cc8dc', pathFlank: '#a4d46c', pathBackdoor: '#ec8fca', locked: '#f29b4b', area: '#ebe5d9', lane: '#f2d45c',
  road: '#c9a36a', bridge: '#e6d7b0', water: '#4fa3e8',
  error: '#ef5b48', warning: '#f0b43c',
  grid: '#ffffff', symmetry: '#c99bf0',
  passCliff: '#e8604c', passBlock: '#b44ce0', passOpen: '#4cc37a', unbuildable: '#e8604c',
  overlayAlpha: 0.55,
  players: ['#2f6de0', '#e0382c', '#2fb34c', '#ffc21f', '#8a45c8', '#29c4d6', '#f08a22', '#ec6fb1'],
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rgb` or `#rrggbb` as 0..1 channels; null for anything else. */
export function hexToRgb(v: string): [number, number, number] | null {
  const s = v.trim();
  if (!HEX.test(s)) return null;
  const h = s.length === 4 ? s.slice(1).split('').map((c) => c + c).join('') : s.slice(1);
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

/** `#rgb` or `#rrggbb` as lower-case `#rrggbb` (what Babylon's `Color3.FromHexString` reads); null for anything else. */
export function normalHex(v: string): string | null {
  const c = hexToRgb(v);
  return c === null ? null : `#${c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** The style with `patch` laid over `base`: a colour that is not `#rgb` / `#rrggbb` is ignored (the base stays), as is an alpha outside 0..1. */
export function mergeViewStyle(base: Readonly<EditorViewStyle>, patch: Partial<EditorViewStyle>): EditorViewStyle {
  const out: EditorViewStyle = { ...base, players: [...base.players] };
  for (const [k, v] of Object.entries(patch) as [keyof EditorViewStyle, unknown][]) {
    if (k === 'players') {
      if (Array.isArray(v)) v.forEach((c, i) => { const h = typeof c === 'string' ? normalHex(c) : null; if (h !== null) out.players[i] = h; });
    } else if (k === 'overlayAlpha') {
      if (typeof v === 'number' && v >= 0 && v <= 1) out.overlayAlpha = v;
    } else if (typeof v === 'string' && k in base) {
      const h = normalHex(v);
      if (h !== null) (out as unknown as Record<string, string>)[k] = h;
    }
  }
  return out;
}

/** The names of the CSS custom properties a theme sets for each colour (`--ed-3d-<kebab name>`, `--ed-3d-player-<n>`, `--ed-3d-overlay-alpha`). */
export function viewStyleVar(key: Exclude<keyof EditorViewStyle, 'players'>): string {
  return `--ed-3d-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
}

/** Reads a style from a theme: `read(name)` returns a custom property's value ('' when unset). Unset or invalid values keep the defaults. */
export function viewStyleFromVars(read: (name: string) => string): EditorViewStyle {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_VIEW_STYLE) as (keyof EditorViewStyle)[]) {
    if (k === 'players') continue;
    const raw = read(viewStyleVar(k)).trim();
    if (raw === '') continue;
    patch[k] = k === 'overlayAlpha' ? Number(raw) : raw;
  }
  patch['players'] = DEFAULT_VIEW_STYLE.players.map((_, i) => read(`--ed-3d-player-${i + 1}`).trim());
  return mergeViewStyle(DEFAULT_VIEW_STYLE, patch as Partial<EditorViewStyle>);
}

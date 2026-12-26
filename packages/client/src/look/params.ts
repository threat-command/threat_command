// Owner: P0, frozen after it. The URL parameters of the look milestone's QA harness (docs/plans/milestone-look.md sections 7 and 8): pure parsing, tested.
//   ?look=-shadows,-particles   switch subsystems off (`-all` switches every one off, `+id` switches one back on afterwards)
//   ?lod=low|medium|high        the detail preset
//   ?res=1920x1080              the render target in pixels, independent of the window (3840x2160 gives true 4K at a 1920x1080 viewport with a device ratio of 2)
//   ?freeze=<tick>              run the sim to that tick, then pause it and step the FX to the same tick
//   ?cam=game|overview|top|<n>  a fixed camera preset (the viewer's `game` preset: pitch 37.5, height 232)
//   ?bench=look                 run the fixed benchmark and report through `__game.bench()`
import { DEFAULT_LOOK_LOD, LOOK_SUBSYSTEM_IDS } from './contracts';
import type { LookLod, LookSubsystemId } from './contracts';

export interface LookToggles {
  /** The ids switched off. */
  readonly off: ReadonlySet<LookSubsystemId>;
  /** Names in the parameter that are not subsystem ids (reported by the HUD, never fatal). */
  readonly unknown: readonly string[];
}

/** Parses `?look=`: a comma list of `-id` (off), `+id` (on) and `-all`. Plain ids are ignored (they are already on). */
export function parseLookParam(value: string | null): LookToggles {
  const off = new Set<LookSubsystemId>();
  const unknown: string[] = [];
  for (const raw of (value ?? '').split(',')) {
    const token = raw.trim();
    if (token === '') continue;
    const sign = token[0] === '-' ? '-' : token[0] === '+' ? '+' : '';
    const name = sign === '' ? token : token.slice(1);
    if (name === 'all') {
      if (sign === '-') for (const id of LOOK_SUBSYSTEM_IDS) off.add(id);
      else if (sign === '+') off.clear();
      continue;
    }
    const id = LOOK_SUBSYSTEM_IDS.find((i) => i === name);
    if (id === undefined) { unknown.push(name); continue; }
    if (sign === '-') off.add(id);
    else if (sign === '+') off.delete(id);
  }
  return { off, unknown };
}

export const isLookOn = (toggles: LookToggles, id: LookSubsystemId): boolean => !toggles.off.has(id);

export type LookLodId = 'low' | 'medium' | 'high';
export function parseLodParam(value: string | null): LookLodId | null {
  const v = value?.toLowerCase();
  return v === 'low' || v === 'medium' || v === 'high' ? v : null;
}

/** The detail preset for an id out of the document's presets, else the built-in High row. */
export function lodFor(id: LookLodId | null, presets: readonly LookLod[] | null): LookLod {
  if (id === null) return presets?.find((p) => p.id === 'high') ?? DEFAULT_LOOK_LOD;
  return presets?.find((p) => p.id === id) ?? { ...DEFAULT_LOOK_LOD, id };
}

/** `1920x1080` to a size; null for anything else (a non-positive side, more than 8192, a missing `x`). */
export function parseResParam(value: string | null): { width: number; height: number } | null {
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(value ?? '');
  if (m === null) return null;
  const width = Number(m[1]);
  const height = Number(m[2]);
  return width >= 320 && height >= 240 && width <= 8192 && height <= 8192 ? { width, height } : null;
}

/** `?freeze=` to a tick number >= 0; null when absent or malformed. */
export function parseFreezeParam(value: string | null): number | null {
  if (value === null || !/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

export type CamPreset = { kind: 'game' } | { kind: 'overview' } | { kind: 'top' } | { kind: 'start'; index: number };
/** `?cam=game|overview|top|start1..start8`; null for anything else. */
export function parseCamParam(value: string | null): CamPreset | null {
  if (value === 'game') return { kind: 'game' };
  if (value === 'overview') return { kind: 'overview' };
  if (value === 'top') return { kind: 'top' };
  const m = /^start([1-8])$/.exec(value ?? '');
  return m === null ? null : { kind: 'start', index: Number(m[1]) - 1 };
}

export type UiMode = 'html' | 'wnd';
/**
 * `?ui=html|wnd`. The engine's own UI is the HTML one; `wnd` (a game that brings EA-style layouts) is the default of the games whose manifest says `ui.kind: wnd`, which pass it as `fallback`
 * (decision L-S6, docs/plans/two-paths.md B12). `?ui=html|wnd` always wins.
 */
export function parseUiParam(value: string | null, fallback: UiMode = 'html'): UiMode {
  return value === 'html' || value === 'wnd' ? value : fallback;
}

/** `?ui-scale=fit|stretch` (decision L-S4). */
export function parseUiScaleParam(value: string | null): 'fit' | 'stretch' {
  return value === 'stretch' ? 'stretch' : 'fit';
}

export interface LookParams {
  toggles: LookToggles;
  lod: LookLodId | null;
  res: { width: number; height: number } | null;
  freeze: number | null;
  cam: CamPreset | null;
  bench: boolean;
  ui: UiMode;
  uiScale: 'fit' | 'stretch';
}

export function parseLookParams(params: URLSearchParams, uiDefault: UiMode = 'html'): LookParams {
  return {
    toggles: parseLookParam(params.get('look')),
    lod: parseLodParam(params.get('lod')),
    res: parseResParam(params.get('res')),
    freeze: parseFreezeParam(params.get('freeze')),
    cam: parseCamParam(params.get('cam')),
    bench: params.get('bench') === 'look',
    ui: parseUiParam(params.get('ui'), uiDefault),
    uiScale: parseUiScaleParam(params.get('ui-scale')),
  };
}

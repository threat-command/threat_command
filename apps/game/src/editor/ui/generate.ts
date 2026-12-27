// The generate screen's model (MK-9, docs/plans/maps-2050.md 4.2 and 5.3 "Generate"): the settings form with its defaults, the generator settings it makes, and the live preview
// runner that turns a burst of changes into one generation at a time, always ending on the latest settings. Pure (timers are injected), so Node tests drive it.
import type { MapGenSettingsV0, MapSeasonV0 } from '@threat-command/packs';
import { SIZES } from './library';

export type SymmetryChoice = 'auto' | 'rotate' | 'mirror-x' | 'mirror-y' | 'mirror-diag' | 'mirror-xy';
/** The layout family (generator 1.3.0): `auto` lets the seed pick one that suits the player count and the size. */
export type LayoutChoice = NonNullable<MapGenSettingsV0['layout']>;

export interface GenerateForm {
  players: number;
  size: 'S' | 'M' | 'L' | 'XL';
  biome: string;
  /** The season the map is drawn in: a look, never another map. Absent (a setup from before there were seasons): summer. */
  season?: MapSeasonV0;
  symmetry: SymmetryChoice;
  /** Opt-in: no symmetry at all. Starts and resources are placed freely and fairness is only measured. */
  wild: boolean;
  resources: 'low' | 'standard' | 'high';
  water: 'none' | 'lakes' | 'river' | 'mixed' | 'coast';
  waterAmount: number;
  roads: 'none' | 'some' | 'many';
  density: number;
  seed: number;
  relief: number;
  cliffs: number;
  plateaus: number;
  expansions: number;
  tech: 'none' | 'some' | 'many';
  lanes: number;
  /** Absent in a setup remembered by an earlier build: the same as `auto`. */
  layout?: LayoutChoice;
}

export const GENERATOR = 'gen.mapgen/1';
export const MAX_SEED = 0xffffffff;

export type MapSizeId = GenerateForm['size'];

/**
 * The size a generated map gets when the player has not chosen one (solar.io, 2026-10-23: "default to larger maps by player count"): 2 players Medium (2,800), 3 or 4 Large (3,600), 5 to 8
 * Huge (4,800). The generator's own default stays Small (committed maps and their lineage name it); this is what the game's screens and the `?game=2050` page ask for.
 */
export function defaultSizeFor(players: number): MapSizeId {
  if (players >= 5) return 'XL';
  if (players >= 3) return 'L';
  return 'M';
}

const SIZE_ORDER: readonly MapSizeId[] = ['S', 'M', 'L', 'XL'];

/** The smallest size that has room for this many bases: on a smaller one the generator refuses every seed (5 or more on Small, 6 or more on Medium), or, for 8 on Large, every seed with a river or in wild mode. */
export function minSizeFor(players: number): MapSizeId {
  if (players >= 8) return 'XL';
  if (players >= 6) return 'L';
  if (players === 5) return 'M';
  return 'S';
}

export const sizeFits = (size: MapSizeId, players: number): boolean => SIZE_ORDER.indexOf(size) >= SIZE_ORDER.indexOf(minSizeFor(players));

/** The form with a new player count; the size follows the count only while it is still the default of the count before (a size the player picked stays, unless the bases no longer fit on it). */
export function withPlayers(f: GenerateForm, players: number): GenerateForm {
  const size = f.size === defaultSizeFor(f.players) ? defaultSizeFor(players) : f.size;
  return { ...f, players, size: sizeFits(size, players) ? size : minSizeFor(players) };
}

export function defaultForm(seed: number, biome: string): GenerateForm {
  return {
    players: 2, size: defaultSizeFor(2), biome, symmetry: 'auto', wild: false, resources: 'standard', water: 'mixed', waterAmount: biome === 'u2050.arid' ? 12 : 30, roads: 'some', density: 50, seed,
    relief: 50, cliffs: 40, plateaus: 1, expansions: 2, tech: 'none', lanes: 3, layout: 'auto',
  };
}

/** The symmetric layouts that suit a player count (docs/plans/maps-2050.md 4.2): mirrors only split the map evenly for 2 and 4. */
export function symmetryChoices(players: number): { id: SymmetryChoice; label: string }[] {
  const out: { id: SymmetryChoice; label: string }[] = [{ id: 'auto', label: 'Best for the player count' }, { id: 'rotate', label: 'Turned around the centre' }];
  if (players === 2) out.push({ id: 'mirror-x', label: 'Mirrored left to right' }, { id: 'mirror-y', label: 'Mirrored top to bottom' }, { id: 'mirror-diag', label: 'Mirrored on the diagonal' });
  if (players === 4) out.push({ id: 'mirror-xy', label: 'Mirrored both ways' });
  return out;
}

const clampInt = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.round(v)));

/** The generator settings of a form. A symmetry that does not suit the player count falls back to `auto`; Wild mode is `none`. */
export function settingsOf(f: GenerateForm): MapGenSettingsV0 {
  const players = clampInt(f.players, 2, 8);
  const symmetry = f.wild ? 'none' : symmetryChoices(players).some((c) => c.id === f.symmetry) ? f.symmetry : 'auto';
  return {
    schema: 'gen.mapgen-settings/0', generator: GENERATOR, seed: clampInt(f.seed, 0, MAX_SEED),
    players, size: f.size, biome: f.biome, symmetry,
    relief: clampInt(f.relief, 0, 100), plateaus: clampInt(f.plateaus, 0, 3), cliffs: clampInt(f.cliffs, 0, 100),
    water: f.water, waterAmount: clampInt(f.waterAmount, 0, 100), roads: f.roads, resources: f.resources,
    expansions: clampInt(f.expansions, 0, 4), tech: f.tech, density: clampInt(f.density, 0, 100), lanes: clampInt(f.lanes, 2, 3),
    layout: f.layout ?? 'auto',
    // summer is no season, so its settings (and the map id made from them) are what they were before there were any
    ...(f.season === undefined || f.season === 'summer' ? {} : { season: f.season }),
  };
}

/** A form from the settings a map was generated with (Generate opens on the open map's own settings, with a new seed only when asked). */
export function formFrom(s: Partial<MapGenSettingsV0> | null, fallback: GenerateForm): GenerateForm {
  if (s === null) return fallback;
  const size = typeof s.size === 'string' && SIZES.some((x) => x.id === s.size) ? s.size : fallback.size;
  const wild = s.symmetry === 'none';
  const sym = s.symmetry !== undefined && s.symmetry !== 'none' ? s.symmetry : fallback.symmetry;
  return {
    ...fallback,
    ...(s.players === undefined ? {} : { players: s.players }), size, ...(s.biome === undefined ? {} : { biome: s.biome }), symmetry: sym, wild,
    ...(s.resources === undefined ? {} : { resources: s.resources }), ...(s.water === undefined ? {} : { water: s.water }), ...(s.waterAmount === undefined ? {} : { waterAmount: s.waterAmount }),
    ...(s.roads === undefined ? {} : { roads: s.roads }), ...(s.density === undefined ? {} : { density: s.density }), ...(s.seed === undefined ? {} : { seed: s.seed }),
    ...(s.relief === undefined ? {} : { relief: s.relief }), ...(s.cliffs === undefined ? {} : { cliffs: s.cliffs }), ...(s.plateaus === undefined ? {} : { plateaus: s.plateaus }),
    ...(s.expansions === undefined ? {} : { expansions: s.expansions }), ...(s.tech === undefined ? {} : { tech: s.tech }), ...(s.lanes === undefined ? {} : { lanes: s.lanes }),
    ...(s.layout === undefined ? {} : { layout: s.layout }), ...(s.season === undefined ? {} : { season: s.season }),
  };
}

/** A seed typed by the player: a whole number 0..4294967295, else null. */
export function parseSeed(text: string): number | null {
  const t = text.trim().replace(/[\s,_]/g, '');
  if (!/^\d{1,10}$/.test(t)) return null;
  const n = Number(t);
  return n <= MAX_SEED ? n : null;
}

/** A fresh seed from a source of random 32-bit words (crypto in the browser, a fixed list in tests). */
export function randomSeed(word: () => number): number { return word() >>> 0; }

export type RunnerState = 'idle' | 'waiting' | 'generating' | 'done' | 'failed';

export interface Timers { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void; now(): number }

const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), now: () => performance.now() };

/**
 * The live preview: `request(settings)` after every change. A burst of requests becomes one generation after `delayMs` of quiet; a request made while a map is generating waits for
 * it and then runs with the newest settings. So at most one generation runs at a time, and the last one always matches the last request.
 */
export class PreviewRunner {
  state: RunnerState = 'idle';
  error: string | null = null;
  /** How long the last generation took, ms. */
  lastMs = 0;
  /** The settings of the map the editor now shows (after the last successful generation). */
  shown: MapGenSettingsV0 | null = null;
  private pending: MapGenSettingsV0 | null = null;
  private timer: unknown = null;
  private running: Promise<void> | null = null;
  private readonly listeners = new Set<() => void>();
  private disposed = false;

  constructor(private readonly generate: (s: MapGenSettingsV0) => Promise<void>, private readonly delayMs = 350, private readonly timers: Timers = realTimers) {}

  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit(): void { for (const fn of [...this.listeners]) fn(); }

  request(s: MapGenSettingsV0): void {
    if (this.disposed) return;
    this.pending = s;
    if (this.timer !== null) this.timers.clear(this.timer);
    if (this.state !== 'generating') this.state = 'waiting';
    this.timer = this.timers.set(() => { this.timer = null; void this.pump(); }, this.delayMs);
    this.emit();
  }

  /** Runs what is pending now and resolves when the editor shows the latest settings (Accept with a change still waiting). */
  async flush(): Promise<void> {
    if (this.timer !== null) { this.timers.clear(this.timer); this.timer = null; }
    while (this.pending !== null || this.running !== null) {
      if (this.running !== null) await this.running;
      else await this.pump();
    }
  }

  get busy(): boolean { return this.state === 'waiting' || this.state === 'generating'; }

  private async pump(): Promise<void> {
    if (this.running !== null || this.pending === null || this.disposed) return;
    const s = this.pending;
    this.pending = null;
    this.state = 'generating';
    this.error = null;
    this.emit();
    const t0 = this.timers.now();
    this.running = (async () => {
      try {
        await this.generate(s);
        this.shown = s;
        this.lastMs = this.timers.now() - t0;
        this.state = 'done';
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        this.state = 'failed';
      }
    })();
    await this.running;
    this.running = null;
    if (this.disposed) return;
    if (this.pending !== null && this.timer === null) { void this.pump(); return; }
    if (this.pending !== null) this.state = 'waiting';
    this.emit();
  }

  dispose(): void { this.disposed = true; if (this.timer !== null) this.timers.clear(this.timer); this.listeners.clear(); }
}

/** The generator's refusal in the player's words, with what to do about it (the view keeps the last map that was made). */
export function generateError(message: string): string {
  const m = message.replace(/^Error:\s*/, '');
  const sym = /supports symmetry .* \(got "([^"]+)"\)/.exec(m);
  if (sym !== null) return `This build's generator only makes turned layouts; "${sym[1]}" arrives with its next version. The view still shows the last map that was made.`;
  return `The generator could not make this map: ${m}`;
}

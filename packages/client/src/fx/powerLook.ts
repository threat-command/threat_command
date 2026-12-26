// Owner: WP-A (Particles and FX). What the 2050 powers that touch a whole army or a whole base look like, and who is shown it (docs/client/power-looks.md). Pure: no Babylon.
// `apps/game/src/render/fx/powerLayer.ts` puts it on the screen.
//
// One treatment for all of them: a unit or a building under a power wears it in its own SKIN (`PowerSkin`: a pattern lit on the model's own surface, so the model, its size and its side's
// colour stay readable, and a hundred of them cost no draw call), and has at most a few MARKS round it (`powerMarks.ts`: a beam, a ring, a seal, a link). The faction gives the material and
// the power gives the form:
//   Argent  cyan hard light, thin and even        Total Network: a wave that runs through the army on one beat, and links; Recall: columns of light; Stand Fast, Hardline: the lattice
//   Kiln    hot iron, amber, slow and heavy       Unbroken: plating with molten seams; Total Mobilisation: a siren turning on each yard; Conscription: a muster flare
//   Null    red and black, hard edges, in steps   Blackout: night rolls out from the power plants; Final Notice: a sealed monolith; Foreclosure: taped off and struck each second;
//                                                 Rapid Print Surge: print lines and frames climbing; Overclock: white-hot reactors, then dead; Lean Draw: one dim breath
//   hacks   the attacker's faction colour and its own kind of noise, and a sign of what was hit over every building it hit
// What a client draws comes only from what it is sent: the public `specialPowerFired`, the events told to the players of a hack, and the poses of its own snapshot. How long a power lasts is
// not in the event; it is read from the rules (`powerBook`). `powerShown` says who sees which.

/** The fields of a pose the powers read; a game `Pose` is one. */
export interface PowerPose {
  readonly id: number; readonly template: string; readonly owner: number;
  readonly x: number; readonly y: number; readonly z: number; readonly yaw: number;
  readonly health: number; readonly dead: boolean; readonly ghost: boolean; readonly contained: boolean; readonly masked: boolean; readonly construction: number;
  readonly underpowered?: boolean; readonly obscured?: boolean;
}

export type PowerKind = 'blackout' | 'notice' | 'unbroken' | 'foreclosure' | 'network' | 'mobilise' | 'surge' | 'overclock' | 'lean' | 'standFast' | 'hardline' | 'conscription' | 'recall' | 'hack';
/** Whose hack it is: each has its own noise. */
export type HackStyle = 'null' | 'argent' | 'fray' | 'kiln';
export const HACK_STYLES: readonly HackStyle[] = ['null', 'argent', 'fray', 'kiln'];
/** What a hack hits, in the order of the signs in the mark shader. */
export const HACK_SIGNS: readonly string[] = ['power', 'supply', 'production', 'defences', 'radar', 'cash'];

export type Rgb = readonly [number, number, number];
export const FACTION_LIGHT: Record<HackStyle, Rgb> = { null: [1.0, 0.13, 0.09], argent: [0.36, 0.84, 1.0], fray: [0.62, 0.95, 0.16], kiln: [1.0, 0.52, 0.10] };

export interface PowerSpec {
  kind: PowerKind;
  /** How long it runs, in ticks (from the rules; for a power that is over at once, how long its look lasts). */
  ticks: number;
  /** Ticks of the state that follows it (Overclock: the plants off). */
  after: number;
  style?: HackStyle;
}

/** What the looks need of the rules: how long each power lasts, and which templates carry its marker. */
export interface PowerBook {
  powers: Map<string, PowerSpec>;
  unbroken: Set<string>; notice: Set<string>; mobilise: Set<string>; surge: Set<string>; standFast: Set<string>; hardline: Set<string>;
  /** The radius of the dome a template carries (the Canopy). */
  domes: Map<string, number>;
  /** Templates a hack of a category hits. */
  hacked: Map<string, Set<string>>;
  plants: Set<string>; structures: Set<string>; headquarters: Set<string>;
  /** The buildings that launch a Blackout. */
  launchers: Set<string>;
  /** Units that fight (Total Network, Lean Draw): everything with a weapon that is no structure and no drone. */
  fighters: Set<string>;
  /** Units that draw power (Lean Draw): any unit of the faction. */
  units: Set<string>;
  /** The length, in ticks, of each timed power's look, by kind (from the rules' seconds): what a run the snapshot carries starts from (`PowerRuns.seed`). */
  kindTicks: Map<PowerKind, number>;
}

interface RuleComponent { type: string; config?: Record<string, unknown> }
interface RuleObject { id: string; kinds?: readonly string[]; components?: readonly RuleComponent[] }
type RulesLike = Record<string, { entries?: unknown[] } | undefined>;

export const TICKS = 30;
/** Ticks the look of a power that is over at once lasts. */
export const MUSTER_TICKS = 90;
export const RECALL_TICKS = 42;
export const CASH_TICKS = 90;
/** Ticks a Blackout's lift lasts after its outage ends (the plants come back in under a second). */
export const BLACKOUT_LIFT_TICKS = 24;

const HACK_POWERS: Record<string, HackStyle> = { 'u2050.Power_Hack': 'null', 'u2050.Power_MeshHack': 'argent', 'u2050.Power_StreetHack': 'fray', 'u2050.Power_WireHack': 'kiln' };
const CARD_KINDS: Record<string, PowerKind> = { leanDraw: 'lean', overclock: 'overclock', printSurge: 'surge', foreclosure: 'foreclosure' };
const RUN_KINDS: Record<string, PowerKind> = { 'power.unbroken': 'unbroken', 'power.finalNotice': 'notice', 'power.totalNetwork': 'network', 'power.totalMobilisation': 'mobilise', 'power.standFast': 'standFast' };

const secs = (c: Record<string, unknown>, key: string): number => { const v = c[key]; return typeof v === 'number' && v > 0 ? Math.max(1, Math.round(v * TICKS)) : 0; };

/** Reads the powers out of a ruleset. A ruleset with none of the component types (Zero Hour's) gives an empty book, and nothing is drawn. */
export function powerBook(rules: RulesLike): PowerBook {
  const book: PowerBook = {
    powers: new Map(), unbroken: new Set(), notice: new Set(), mobilise: new Set(), surge: new Set(), standFast: new Set(), hardline: new Set(), domes: new Map(), hacked: new Map(),
    plants: new Set(), structures: new Set(), headquarters: new Set(), launchers: new Set(), fighters: new Set(), units: new Set(), kindTicks: new Map(),
  };
  const lengthOf = (kind: PowerKind, ticks: number): void => { if (ticks > 0 && !book.kindTicks.has(kind)) book.kindTicks.set(kind, ticks); };
  const objects = (rules['objects']?.entries ?? []) as readonly RuleObject[];
  const put = (id: unknown, spec: PowerSpec): void => { if (typeof id === 'string' && !book.powers.has(id)) book.powers.set(id, spec); };
  const cats = new Map<string, { kinds: Set<string>; components: Set<string> }>();
  for (const o of objects) {
    for (const c of o.components ?? []) {
      const cfg = c.config ?? {};
      const id = cfg['specialPower'];
      const run = RUN_KINDS[c.type];
      if (run !== undefined) { put(id, { kind: run, ticks: secs(cfg, 'seconds'), after: 0 }); lengthOf(run, secs(cfg, 'seconds')); }
      else if (c.type === 'power.nullCard' && CARD_KINDS[String(cfg['effect'])] !== undefined) {
        const card = CARD_KINDS[String(cfg['effect'])] as PowerKind;
        put(id, { kind: card, ticks: secs(cfg, 'seconds'), after: secs(cfg, 'offlineSeconds') });
        lengthOf(card, secs(cfg, 'seconds'));
      }
      else if (c.type === 'power.recallUnits') put(id, { kind: 'recall', ticks: RECALL_TICKS, after: 0 });
      else if (c.type === 'power.spawn' && id === 'u2050.Power_Conscription') put(id, { kind: 'conscription', ticks: MUSTER_TICKS, after: 0 });
      else if (c.type === 'power.hackPower') {
        put(id, { kind: 'hack', ticks: 0, after: 0, style: HACK_POWERS[String(id)] ?? 'null' });
        for (const k of (cfg['categories'] ?? []) as { id: string; anyKind?: string[]; anyComponent?: string[] }[]) if (!cats.has(k.id)) cats.set(k.id, { kinds: new Set(k.anyKind ?? []), components: new Set(k.anyComponent ?? []) });
      } else if (c.type === 'power.lineSpawn' && id === 'u2050.Power_Hardline' && typeof cfg['template'] === 'string') book.hardline.add(cfg['template']);
    }
  }
  for (const o of objects) {
    const kinds = o.kinds ?? [];
    const structure = kinds.includes('structure');
    if (structure) book.structures.add(o.id);
    if (kinds.includes('fsPower')) book.plants.add(o.id);
    if (kinds.includes('commandCenter')) book.headquarters.add(o.id);
    const unit = !structure && !kinds.includes('drone') && (kinds.includes('vehicle') || kinds.includes('infantry') || kinds.includes('aircraft'));
    if (unit && kinds.includes('selectable')) { book.units.add(o.id); if (kinds.includes('canAttack')) book.fighters.add(o.id); }
    for (const c of o.components ?? []) {
      if (c.type === 'power.blackout') book.launchers.add(o.id);
      else if (c.type === 'unbroken') book.unbroken.add(o.id);
      else if (c.type === 'finalNotice') book.notice.add(o.id);
      else if (c.type === 'mobilise') book.mobilise.add(o.id);
      else if (c.type === 'standFast') book.standFast.add(o.id); // the hard-light walls, and the Canopy for its dome
      else if (c.type === 'domeShield' && typeof c.config?.['radius'] === 'number') book.domes.set(o.id, c.config['radius']);
      else if (c.type === 'production' && c.config?.['printSurge'] === true) book.surge.add(o.id);
    }
    if (structure) for (const [cat, w] of cats) {
      if (!kinds.some((k) => w.kinds.has(k)) && !(o.components ?? []).some((c) => w.components.has(c.type))) continue;
      let s = book.hacked.get(cat);
      if (s === undefined) { s = new Set(); book.hacked.set(cat, s); }
      s.add(o.id);
    }
  }
  if (cats.size > 0) book.hacked.set('cash', book.headquarters);
  return book;
}

/**
 * Who is shown a power. `specialPowerFired` goes to every player, so every client knows of every launch; a power on something is drawn on what that client's own snapshot shows, so it never
 * says where a hidden thing is. Lean Draw changes nothing that can be seen on a unit, so it is told to its owner and allies only. A hack's events reach only its two players (ui/events.ts).
 */
export function powerShown(kind: PowerKind, by: number, viewer: number, allied: boolean): boolean {
  return kind !== 'lean' || by === viewer || allied;
}

/** One power that runs. */
export interface PowerRun {
  kind: PowerKind;
  /** Who launched it. */
  by: number;
  /** First tick, first tick it is over, first tick its after-state is over. */
  from: number; until: number; off: number;
  source: number;
  /** The object it was put on (Final Notice, Conscription), or -1. */
  target: number;
  /** The players it is done to (Blackout, a hack). */
  victims: number[];
  category: string;
  style: HackStyle;
}

/**
 * A timed power a snapshot carries for a player (`PlayerBlock.runs`): its kind, the tick it is over, the tick its after-state is over, and a Final Notice's object (else 0).
 * A Blackout or a hack also has its launch tick (`from`) and the player it is done to (`victim`); a hack its `category` and hack `power` id.
 */
export interface PowerRunRow { readonly kind: string; readonly until: number; readonly off: number; readonly target: number; readonly from?: number; readonly victim?: number; readonly category?: string; readonly power?: string }

/** The sim's events the looks read, as loosely as they are used. */
export interface PowerEvent {
  readonly type: string; readonly tick: number;
  readonly player?: number; readonly power?: string; readonly source?: number | null; readonly target?: number; readonly by?: number; readonly victims?: readonly number[];
  readonly durationTicks?: number; readonly damageType?: string; readonly category?: string; readonly id?: number; readonly victim?: number; readonly producer?: number; readonly dome?: number;
  readonly from?: { readonly x: number; readonly y: number }; readonly to?: { readonly x: number; readonly y: number }; readonly pos?: { readonly x: number; readonly y: number };
}

/** The patterns of a skin, as the shader numbers them. */
export const SKIN = { none: 0, plate: 1, wave: 2, notice: 3, seized: 4, print: 5, siren: 6, glitch: 7, flash: 8, overheat: 9, dim: 10, lattice: 11 } as const;

/** What a model wears this frame. One per view, written in place. */
export interface PowerSkin {
  kind: number;
  /** 0..1: how strongly it is on. */
  amount: number;
  /** Ticks since it began on this object, and a number of the object's own. */
  age: number; seed: number;
  /** A moment's flash on top, 0..1 (the start, a hit). */
  flash: number;
  /** The pattern's own three numbers. */
  a: number; b: number; c: number;
  rgb: [number, number, number];
}
export const noSkin = (): PowerSkin => ({ kind: 0, amount: 0, age: 0, seed: 0, flash: 0, a: 0, b: 0, c: 0, rgb: [1, 1, 1] });

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** A number of an object's own, 0..1. */
export const seedOf = (id: number): number => { const v = Math.sin(id * 12.9898) * 43758.5453; return v - Math.floor(v); };

/**
 * A long power's strength: full at once, eased down to `hold` over the first two seconds so that half a minute of it is not tiring, and out over the last half second.
 */
export function buffStrength(age: number, left: number, hold = 0.62): number {
  if (age < 0 || left <= 0) return 0;
  const rise = clamp01(age / 6);
  const settle = 1 - (1 - hold) * clamp01((age - 24) / 40);
  return rise * settle * clamp01(left / 15);
}

// ---- Blackout ----

/** Ticks between one power plant going out and the next, and the ticks the dark takes to reach the last building after them. */
export const PLANT_STEP = 4;
export const PLANTS_MAX = 20;
export const SWEEP_TICKS = 30;
/** The dark lies this far past the last building, and no further than this from the middle. */
export const NIGHT_MARGIN = 130;
export const NIGHT_MAX = 760;
/** How far a building that keeps working in the night is dimmed. */
export const NIGHT_DIM = 0.4;

export interface NightPlan {
  x: number; y: number;
  /** Where the dark ends. */
  reach: number;
  /** Ticks after the launch each building goes out. */
  delay: Map<number, number>;
  /** The power plant whose line a building hangs on (its arc comes from there); none for a plant. */
  feed: Map<number, number>;
  /** The tick after the launch the front leaves the plants, and its speed in units a tick. */
  start: number; speed: number;
}

/**
 * The order a base goes dark in: its power plants first, one after another from the middle out, then the dark runs out from them. Built from the buildings the viewer sees, so the sweep comes
 * from the victim's own plants and never points at the building that launched it.
 */
export function nightPlan(seen: readonly { id: number; x: number; y: number; plant: boolean }[]): NightPlan | null {
  if (seen.length === 0) return null;
  const plants = seen.filter((s) => s.plant);
  const core = plants.length > 0 ? plants : seen;
  let x = 0, y = 0;
  for (const s of core) { x += s.x / core.length; y += s.y / core.length; }
  const far = (s: { x: number; y: number }): number => Math.hypot(s.x - x, s.y - y);
  const delay = new Map<number, number>();
  const feed = new Map<number, number>();
  [...plants].sort((a, b) => far(a) - far(b) || a.id - b.id).forEach((p, i) => delay.set(p.id, Math.min(PLANTS_MAX, i * PLANT_STEP)));
  const start = plants.length === 0 ? 0 : 5;
  let most = 1;
  for (const s of seen) most = Math.max(most, far(s));
  const reach = Math.min(NIGHT_MAX, most + NIGHT_MARGIN);
  const speed = Math.max(14, reach / SWEEP_TICKS);
  for (const s of seen) {
    if (s.plant) continue;
    delay.set(s.id, start + Math.min(SWEEP_TICKS, far(s) / speed));
    let best = -1, bd = Infinity;
    for (const p of plants) { const d = Math.hypot(p.x - s.x, p.y - s.y); if (d < bd) { bd = d; best = p.id; } }
    if (best >= 0) feed.set(s.id, best);
  }
  return { x, y, reach, delay, feed, start, speed };
}

/** How dark a building is `since` ticks after the dark reached it: the lights stutter twice, then are out. */
export function outageLevel(since: number): number {
  if (since < 0) return 0;
  if (since < 2) return 0.85;
  if (since < 4) return 0.2;
  if (since < 6) return 1;
  if (since < 8) return 0.45;
  return 1;
}

// ---- the powers that run ----

export interface PowerWorld {
  readonly viewer: number;
  /** Whether two players are enemies; allies (or the same player) otherwise not. */
  enemies(a: number, b: number): boolean;
  allies(a: number, b: number): boolean;
}

/** A unit a Recall moved: where it left and where it stands. An end the viewer did not see is null. */
export interface RecallJump { id: number; tick: number; from: { x: number; y: number; z: number } | null; to: { x: number; y: number; z: number } | null }

const live = (p: PowerPose): boolean => !p.dead && !p.ghost && !p.contained && !p.masked && p.obscured !== true;
const finished = (p: PowerPose): boolean => p.construction < 0 || p.construction >= 100;

/** Follows the powers that run from the events a client is sent. */
export class PowerRuns {
  readonly runs: PowerRun[] = [];
  readonly jumps: RecallJump[] = [];
  /** The last tick an object was hit (an Unbroken vehicle flares), and the last tick a yard turned out a batch. */
  readonly struck = new Map<number, number>();
  /** The last tick a building lost health to nobody's weapon (`foreclosureStep` strikes with no source, unresistable): that it was struck settles that it is unpowered. */
  readonly taken = new Map<number, number>();
  readonly made = new Map<number, number>();
  /** Carriers whose dome is down: shot out, and not charged up again. */
  readonly bare = new Set<number>();
  /** The tick a Hardline segment came into sight. */
  readonly raised = new Map<number, number>();
  readonly nights = new Map<PowerRun, Map<number, NightPlan>>();
  private readonly moves: { id: number; tick: number; from: { x: number; y: number }; to: { x: number; y: number } }[] = [];
  private readonly recalls: { by: number; tick: number }[] = [];
  private readonly hackers: { by: number; tick: number; style: HackStyle }[] = [];
  private lastTick = -1;

  constructor(readonly book: PowerBook) {}

  clear(): void {
    this.runs.length = 0; this.jumps.length = 0; this.struck.clear(); this.taken.clear(); this.made.clear(); this.raised.clear(); this.bare.clear(); this.nights.clear();
    this.moves.length = 0; this.recalls.length = 0; this.hackers.length = 0; this.lastTick = -1;
  }

  private start(run: PowerRun): PowerRun {
    // a launch while it runs keeps the later end, as the sim does; it does not start its look again
    const had = this.runs.find((r) => r.kind === run.kind && r.by === run.by && r.target === run.target && r.category === run.category && run.from < r.until && run.kind !== 'conscription');
    if (had !== undefined) {
      had.until = Math.max(had.until, run.until); had.off = Math.max(had.off, run.off);
      for (const v of run.victims) if (!had.victims.includes(v)) had.victims.push(v); // a Blackout's victims: one row each, one run
      return had;
    }
    this.runs.push(run);
    return run;
  }

  /**
   * Begins the runs a snapshot says are running for player `by` (`PlayerBlock.runs`), for a client that was not told of their launch: a load, a late join, or a look that
   * was not yet on the screen when its launch came. A run it already has (begun by the launch event) is kept, not doubled. Its start is the end less the rules' length, so the
   * look is at the age it would have had; a row a viewer may not be shown is skipped, as its event would have been.
   */
  seed(by: number, rows: readonly PowerRunRow[], tick: number, world: PowerWorld): void {
    for (const row of rows) {
      const kind = row.kind as PowerKind;
      if (kind === 'blackout' || kind === 'hack') { this.seedOutage(by, row, kind, tick, world); continue; }
      const ticks = this.book.kindTicks.get(kind);
      if (ticks === undefined || row.off <= tick || !powerShown(kind, by, world.viewer, world.allies(by, world.viewer))) continue;
      this.start({ kind, by, from: row.until - ticks, until: row.until, off: row.off, source: -1, target: kind === 'notice' ? row.target : -1, victims: [], category: '', style: 'null' });
    }
  }

  /**
   * A Blackout's or a hack's row: the look starts at its launch tick, as its launch event would have started it. The row goes to the viewers its event would have gone to
   * (a hack: its two players). A Blackout is one row per victim; a victim the run already has is kept, another is added to it.
   */
  private seedOutage(by: number, row: PowerRunRow, kind: 'blackout' | 'hack', tick: number, world: PowerWorld): void {
    const from = row.from ?? -1;
    const victim = row.victim ?? -1;
    if (from < 0 || victim < 0) return;
    const off = kind === 'blackout' ? row.until + BLACKOUT_LIFT_TICKS : row.until;
    if (off <= tick) return;
    if (kind === 'hack' && world.viewer !== by && world.viewer !== victim) return;
    if (kind === 'blackout') { this.start({ kind, by, from, until: row.until, off, source: -1, target: -1, victims: [victim], category: '', style: 'null' }); return; }
    const style = this.book.powers.get(row.power ?? '')?.style ?? 'null';
    this.start({ kind, by, from, until: row.until, off, source: -1, target: victim, victims: [victim], category: row.category ?? '', style });
  }

  /** One sim event, as the viewer was told it. */
  event(e: PowerEvent): void {
    const t = e.tick;
    switch (e.type) {
      case 'domeBroken': this.bare.add(e.dome ?? -1); return;
      case 'domeRestored': this.bare.delete(e.dome ?? -1); return;
      case 'specialPowerFired': {
        const spec = this.book.powers.get(e.power ?? '');
        const by = e.player;
        if (spec === undefined || by === undefined) return;
        if (spec.kind === 'recall') { this.recalls.push({ by, tick: t }); return; }
        if (spec.kind === 'hack') {
          this.hackers.push({ by, tick: t, style: spec.style ?? 'null' });
          for (const r of this.runs) if (r.kind === 'hack' && r.by === by && r.from === t) r.style = spec.style ?? 'null';
          return;
        }
        this.start({ kind: spec.kind, by, from: t, until: t + spec.ticks, off: t + spec.ticks + spec.after, source: e.source ?? -1, target: spec.kind === 'notice' || spec.kind === 'conscription' ? e.target ?? -1 : -1, victims: [], category: '', style: 'null' });
        return;
      }
      case 'blackoutStarted': {
        const until = t + (e.durationTicks ?? 0);
        this.start({ kind: 'blackout', by: e.by ?? 0, from: t, until, off: until + BLACKOUT_LIFT_TICKS, source: -1, target: -1, victims: [...(e.victims ?? [])], category: '', style: 'null' });
        return;
      }
      case 'hackIncoming': {
        const cash = e.category === 'cash';
        const until = t + (cash ? CASH_TICKS : e.durationTicks ?? 0);
        const style = this.hackers.find((h) => h.by === e.by && h.tick === t)?.style ?? 'null';
        this.start({ kind: 'hack', by: e.by ?? 0, from: t, until, off: until, source: -1, target: e.target ?? -1, victims: e.target === undefined ? [] : [e.target], category: e.category ?? '', style });
        return;
      }
      case 'hackEnded':
        if (e.category !== 'cash') for (const r of this.runs) if (r.kind === 'hack' && r.by === e.by && r.target === e.target && r.category === e.category) { r.until = Math.min(r.until, t); r.off = r.until; }
        return;
      case 'teleported': if (e.id !== undefined && e.from !== undefined && e.to !== undefined) this.moves.push({ id: e.id, tick: t, from: e.from, to: e.to }); return;
      case 'unitProduced': if (e.producer !== undefined) this.made.set(e.producer, t); return;
      case 'damaged':
        if (e.victim === undefined || this.runs.length === 0) return;
        this.struck.set(e.victim, t);
        if (e.source === null && e.damageType === 'unresistable') this.taken.set(e.victim, t);
        return;
      default: return;
    }
  }

  /** The state for a tick: ends what is over, pairs a Recall with the units it moved, lays out a Blackout. Work is done once a tick; a tick that goes back (a load, a new game) forgets all. */
  sync(tick: number, cur: ReadonlyMap<number, PowerPose>, prev: ReadonlyMap<number, PowerPose>, world: PowerWorld): void {
    if (tick < this.lastTick) this.clear();
    if (tick === this.lastTick) return;
    this.lastTick = tick;
    for (let i = this.runs.length - 1; i >= 0; i--) { const r = this.runs[i] as PowerRun; if (tick >= r.off) { this.runs.splice(i, 1); this.nights.delete(r); } }
    this.pairRecalls(tick, cur, prev, world);
    for (let i = this.jumps.length - 1; i >= 0; i--) if (tick - (this.jumps[i] as RecallJump).tick > RECALL_TICKS) this.jumps.splice(i, 1);
    if (this.runs.length === 0) { this.struck.clear(); this.taken.clear(); this.made.clear(); }
    for (const r of this.runs) {
      if (r.kind !== 'blackout' || this.nights.has(r)) continue;
      const plans = new Map<number, NightPlan>();
      for (const v of r.victims) {
        const seen: { id: number; x: number; y: number; plant: boolean }[] = [];
        for (const p of cur.values()) if (p.owner === v && live(p) && finished(p) && this.book.structures.has(p.template)) seen.push({ id: p.id, x: p.x, y: p.y, plant: this.book.plants.has(p.template) });
        const plan = nightPlan(seen);
        if (plan !== null) plans.set(v, plan);
      }
      this.nights.set(r, plans);
    }
    if (this.book.hardline.size > 0) {
      for (const p of cur.values()) if (this.book.hardline.has(p.template) && live(p) && !this.raised.has(p.id)) this.raised.set(p.id, prev.size === 0 ? tick - 1000 : tick);
      for (const id of this.raised.keys()) if (!cur.has(id)) this.raised.delete(id);
    }
  }

  /**
   * A Recall says who pressed it; the `teleported` events of its tick say who went where. An enemy is told of a move only when it sees the unit now, and then of both ends: the end it did not
   * see (the unit was not in its last snapshot) is dropped here. A unit it saw leave with no event told (the Hub is out of its sight) gets only the end it saw.
   */
  private pairRecalls(tick: number, cur: ReadonlyMap<number, PowerPose>, prev: ReadonlyMap<number, PowerPose>, world: PowerWorld): void {
    for (const r of this.recalls) {
      const mine = r.by === world.viewer || world.allies(r.by, world.viewer);
      const told = new Set<number>();
      for (const m of this.moves) {
        const p = cur.get(m.id);
        if (m.tick !== r.tick || p === undefined || p.owner !== r.by) continue;
        told.add(m.id);
        const was = prev.get(m.id);
        this.jumps.push({ id: m.id, tick: m.tick, from: mine || was !== undefined ? { x: m.from.x, y: m.from.y, z: was?.z ?? p.z } : null, to: { x: m.to.x, y: m.to.y, z: p.z } });
      }
      if (!mine && tick - r.tick <= 1) for (const p of prev.values()) if (p.owner === r.by && this.book.units.has(p.template) && live(p) && !cur.has(p.id) && !told.has(p.id)) this.jumps.push({ id: p.id, tick: r.tick, from: { x: p.x, y: p.y, z: p.z }, to: null });
    }
    this.recalls.length = 0; this.moves.length = 0;
    for (let i = this.hackers.length - 1; i >= 0; i--) if ((this.hackers[i] as { tick: number }).tick < tick - 1) this.hackers.splice(i, 1);
  }

  /** Whether a building is without power for Foreclosure (`upkeep/foreclosure.ts`): switched off by a brown-out, or its owner's power is cut now. Or it was just struck, which settles it. */
  unpowered(p: PowerPose, tick: number): boolean {
    if (p.underpowered === true || tick - (this.taken.get(p.id) ?? -1000) <= TICKS + 5) return true;
    return this.runs.some((r) => tick >= r.from && tick < r.until && r.victims.includes(p.owner) && (r.kind === 'blackout' || (r.kind === 'hack' && r.category === 'power')));
  }

  /** Whether a run is on this object now (not its look's strength: `skin` has that). */
  touches(r: PowerRun, p: PowerPose, tick: number, world: PowerWorld): boolean {
    const b = this.book;
    if (!live(p) || tick >= r.off) return false;
    const own = p.owner === r.by;
    switch (r.kind) {
      case 'unbroken': return own && b.unbroken.has(p.template);
      case 'notice': return own && p.id === r.target;
      case 'network': return own && b.fighters.has(p.template);
      case 'mobilise': return own && b.mobilise.has(p.template) && finished(p);
      case 'surge': return own && b.surge.has(p.template) && finished(p);
      case 'overclock': return own && b.plants.has(p.template) && finished(p);
      case 'lean': return own && b.units.has(p.template);
      case 'standFast': return own && b.standFast.has(p.template);
      case 'conscription': return own && p.id === r.target;
      case 'foreclosure': return !own && b.structures.has(p.template) && finished(p) && world.enemies(r.by, p.owner) && this.unpowered(p, tick);
      case 'blackout': return r.victims.includes(p.owner) && b.structures.has(p.template) && finished(p);
      case 'hack': return finished(p) && r.victims.includes(p.owner) && b.hacked.get(r.category)?.has(p.template) === true;
      default: return false;
    }
  }

  /** Whether the lights of a building are held (0) or put out (1) by a power, or null: the ordinary low-power look decides (render/offline.ts). */
  lights(p: PowerPose, time: number): number | null {
    if (!this.book.structures.has(p.template)) return null;
    for (const r of this.runs) {
      if (r.kind === 'blackout' && time < r.until && r.victims.includes(p.owner)) {
        const at = this.nights.get(r)?.get(p.owner)?.delay.get(p.id);
        const cut = p.underpowered === true || this.book.plants.has(p.template) || (['production', 'defences', 'radar'] as const).some((c) => this.book.hacked.get(c)?.has(p.template) === true);
        if (at !== undefined) return outageLevel(time - r.from - at) * (cut ? 1 : NIGHT_DIM); // one that needs no power is only dimmed: it still works
      }
      if (r.kind === 'overclock' && p.owner === r.by && time >= r.until && time < r.off && this.book.plants.has(p.template)) return outageLevel(time - r.until);
    }
    return null;
  }

  /** Whether a template is the building that launches a Blackout. */
  isLauncher(template: string): boolean { return this.book.launchers.has(template); }

  /** What an object wears at `time`; false when nothing. The strongest claim wins: a jump, a seal, what is done to it, then what is done for it. */
  skin(p: PowerPose, time: number, world: PowerWorld, out: PowerSkin): boolean {
    out.kind = SKIN.none; out.amount = 0; out.flash = 0; out.a = 0; out.b = 0; out.c = 0;
    if (this.runs.length === 0 && this.jumps.length === 0 && this.raised.size === 0) return false;
    if (!live(p)) return false;
    out.seed = seedOf(p.id);
    let best = 0;
    for (const j of this.jumps) if (j.id === p.id && j.to !== null) { const age = time - j.tick; const k = clamp01(1 - age / 34); if (k > 0) { out.kind = SKIN.flash; out.amount = k * k; out.age = age; out.flash = k; setRgb(out, FACTION_LIGHT.argent); return true; } }
    for (const r of this.runs) {
      const rank = SKIN_RANK[r.kind];
      if (rank <= best || time < r.from || !powerShown(r.kind, r.by, world.viewer, world.allies(r.by, world.viewer)) || !this.touches(r, p, Math.floor(time), world)) continue;
      if (this.wear(r, p, time, out)) best = rank;
    }
    if (best === 0) {
      const up = this.raised.get(p.id);
      if (up !== undefined) { const age = time - up; out.kind = SKIN.lattice; out.age = age; out.amount = 0.45 + 0.55 * clamp01(1 - age / 24); out.flash = clamp01(1 - age / 14); setRgb(out, FACTION_LIGHT.argent); best = 1; }
    }
    return best > 0;
  }

  private wear(r: PowerRun, p: PowerPose, time: number, out: PowerSkin): boolean {
    const age = time - r.from;
    const left = r.until - time;
    const hit = clamp01(1 - (time - (this.struck.get(p.id) ?? -1000)) / 9);
    out.age = age;
    switch (r.kind) {
      case 'unbroken': {
        // each vehicle takes the heat a moment after its neighbour; a vehicle held at its last point of health burns brighter, and every hit it shrugs off flares
        const lag = 7 * out.seed;
        out.kind = SKIN.plate; out.amount = buffStrength(age - lag, left, 0.72); out.flash = Math.max(clamp01(1 - (age - lag) / 16) * (age >= lag ? 1 : 0), hit * 0.55); out.a = p.health < 0.03 ? 1 : 0; setRgb(out, FACTION_LIGHT.kiln);
        return out.amount > 0;
      }
      case 'network': out.kind = SKIN.wave; out.amount = buffStrength(age, left, 0.7); setRgb(out, FACTION_LIGHT.argent); return out.amount > 0;
      case 'notice': out.kind = SKIN.notice; out.amount = buffStrength(age, left, 0.9); out.flash = Math.max(clamp01(1 - age / 14), hit); setRgb(out, FACTION_LIGHT.null); return out.amount > 0;
      case 'foreclosure': out.kind = SKIN.seized; out.amount = buffStrength(age, left, 0.8); out.flash = strikeAt(r, time); setRgb(out, FACTION_LIGHT.null); return out.amount > 0;
      case 'surge': out.kind = SKIN.print; out.amount = buffStrength(age, left, 0.85); out.flash = clamp01(1 - age / 14); setRgb(out, FACTION_LIGHT.null); return out.amount > 0;
      case 'mobilise': out.kind = SKIN.siren; out.amount = buffStrength(age, left, 0.75); out.a = sirenAngle(time, p.id) - p.yaw; out.flash = clamp01(1 - (time - (this.made.get(p.id) ?? -1000)) / 14); setRgb(out, FACTION_LIGHT.kiln); return out.amount > 0;
      case 'conscription': out.kind = SKIN.siren; out.amount = clamp01(left / 30); out.a = sirenAngle(time * 2, p.id) - p.yaw; out.flash = clamp01(1 - age / 20); setRgb(out, FACTION_LIGHT.kiln); return out.amount > 0;
      case 'overclock':
        if (left <= 0) return false;
        // hotter as it goes: the last five seconds stutter, so the shut-down that follows is no surprise
        out.kind = SKIN.overheat; out.amount = clamp01(age / 10) * (0.62 + 0.38 * clamp01(age / Math.max(1, r.until - r.from))); out.flash = Math.max(clamp01(1 - age / 16), left < 150 ? 0.35 * (0.5 + 0.5 * Math.sin(time * 0.9)) : 0); setRgb(out, FACTION_LIGHT.null); return true;
      case 'lean': { const k = leanPulse(age, left); out.kind = SKIN.dim; out.amount = k; setRgb(out, FACTION_LIGHT.null); return k > 0; }
      case 'standFast': out.kind = SKIN.lattice; out.amount = buffStrength(age, left, 0.85); out.flash = clamp01(1 - age / 18); out.a = 1; setRgb(out, FACTION_LIGHT.argent); return out.amount > 0;
      case 'hack': out.kind = SKIN.glitch; out.amount = clamp01(age / 3) * clamp01(left / 9); out.flash = clamp01(1 - age / 10); out.a = HACK_STYLES.indexOf(r.style); setRgb(out, FACTION_LIGHT[r.style]); return out.amount > 0;
      case 'blackout': {
        const at = this.nights.get(r)?.get(p.owner)?.delay.get(p.id);
        if (at === undefined || left <= 0) return false;
        const since = age - at;
        // the surge that kills it: white the moment it goes, then nothing but the dark
        const k = clamp01(1 - Math.abs(since) / 5) * (since > -5 ? 1 : 0);
        out.kind = SKIN.flash; out.age = since; out.amount = k * (this.book.plants.has(p.template) ? 1 : 0.5); out.flash = 0; out.rgb[0] = 0.75; out.rgb[1] = 0.85; out.rgb[2] = 1;
        return k > 0;
      }
      default: return false;
    }
  }
}

/** Which power's skin an object wears when two are on it: what is done to it before what is done for it. */
const SKIN_RANK: Record<PowerKind, number> = { recall: 0, hardline: 0, lean: 1, network: 2, standFast: 3, surge: 4, mobilise: 4, overclock: 5, conscription: 6, unbroken: 7, foreclosure: 8, blackout: 9, hack: 10, notice: 11 };

function setRgb(out: PowerSkin, c: Rgb): void { out.rgb[0] = c[0]; out.rgb[1] = c[1]; out.rgb[2] = c[2]; }

/** Foreclosure strikes when the ticks left are a whole second (`foreclosureStep`): 1 on the strike, gone a third of a second later. */
export function strikeAt(r: Pick<PowerRun, 'until'>, time: number): number {
  const left = r.until - time;
  if (left < 0) return 0;
  const since = (TICKS - (left % TICKS)) % TICKS;
  return Math.max(0, 1 - since / 11);
}

/** The angle of a building's siren: a turn in two seconds, no two buildings together. */
export const sirenAngle = (time: number, id: number): number => (time / 60 + seedOf(id)) * Math.PI * 2;

/** Lean Draw: the army breathes in once when it starts, and once, fainter, when it is over. */
export function leanPulse(age: number, left: number): number {
  const bump = (t: number, len: number): number => (t < 0 || t > len ? 0 : Math.sin((Math.PI * t) / len));
  return Math.max(bump(age, 48), 0.6 * bump(24 - left, 24));
}

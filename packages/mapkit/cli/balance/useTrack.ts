// What a side did with its roster, counted from sim events (docs/plans/2050-ai-roster.md, the roster-use gates RU1 to RU6). Pure: templates' facts come in through a callback, so a test
// feeds it hand-written events. It reads events only; it never touches the sim. `aggregate` side: rosterUse.ts.
import type { LoggedCommand, SimEvent } from '@threat-command/sim';

export const TPS = 30;
/** RU3: enemy aircraft worth this much, alive this long, is a threat the side should answer; it has `AA_ANSWER_TICKS` after that. */
export const AA_VALUE = 1500;
export const AA_ALIVE_TICKS = 60 * TPS;
export const AA_ANSWER_TICKS = 90 * TPS;
/** RU3: a detector is due this long after the first damage from an attacker that was stealthed. */
export const DETECTOR_ANSWER_TICKS = 120 * TPS;
/** RU4: a power that stayed ready this long without a shot counts as "ready for 2 minutes". */
export const POWER_IDLE_TICKS = 120 * TPS;
/** RU2: a unit counts as held after this many unit-ticks alive (2 unit-minutes). */
export const HELD_TICKS = 120 * TPS;
/** RU6: a base attack ends when the side's structures take no enemy damage for this long. */
export const ATTACK_GAP_TICKS = 30 * TPS;

/** What one template is, for the counting: read from the ruleset by the harness (`factsOf` in match.ts). */
export interface TemplateFacts {
  unit: boolean;
  structure: boolean;
  aircraft: boolean;
  infantry: boolean;
  /** Any weapon that can hit aircraft. */
  antiAir: boolean;
  detector: boolean;
  /** A structure infantry can garrison (`container.garrison`). */
  garrison: boolean;
  /** A vehicle that carries infantry (`container.transport`). */
  transport: boolean;
}
export const NO_FACTS: TemplateFacts = { unit: false, structure: false, aircraft: false, infantry: false, antiAir: false, detector: false, garrison: false, transport: false };

export interface UseEnv {
  factsOf(template: string): TemplateFacts;
  costOf(template: string): number;
  relation(a: number, b: number): 'allies' | 'enemies' | 'neutral';
  /** Ticks a power takes to recharge; 0 when unknown. */
  reloadTicks(power: string): number;
  /** The templates an upgrade changes (empty: unknown), and its cost. */
  upgradeTargets(upgrade: string): readonly string[];
  upgradeCost(upgrade: string): number;
  /** A power whose module accepts a press and never emits `specialPowerFired` (see `SILENT_POWER_MECHANICS`); absent: none. */
  silentPower?(power: string): boolean;
}

/**
 * Power mechanics (the roster index's `power:<kind>`) whose sim module takes the press without emitting `specialPowerFired`: the Tick's Detonate (`latch/index.ts` `initiate`) and the pack and unpack
 * of a mobile base (`combat/pack.ts` `initiate`). Both are `updateModuleStartsAttack` modules, which must call `PowerSlot.markTriggered` themselves (contracts.ts, `PowerModuleHooks`), and neither does,
 * for a player's press as much as for the AI's. Until they do, an accepted press of these is read from the command log (`acceptedPresses`). A sim that emits the event is not counted twice.
 */
export const SILENT_POWER_MECHANICS: ReadonlySet<string> = new Set(['power:tickDetonate', 'power:pack', 'power:unpack']);

/**
 * The `specialPowerFired` events the sim did not emit for the presses of one step: a logged `specialPower` command of a silent power, for an object the step did not refuse (`commandRejected`) and
 * for which the step emitted no `specialPowerFired` of the same power. Placed before the step's own events by the caller, so the source is still alive when they are counted (a Detonate kills it).
 */
export function acceptedPresses(commands: readonly LoggedCommand[], events: readonly SimEvent[], env: UseEnv): SimEvent[] {
  const out: SimEvent[] = [];
  if (env.silentPower === undefined) return out;
  const refused = new Set<string>();
  const emitted = new Set<string>();
  for (const e of events) {
    if (e.type === 'commandRejected' && e.commandType === 'specialPower') for (const id of e.objects) refused.add(`${e.player}|${id}`);
    else if (e.type === 'specialPowerFired') emitted.add(`${e.player}|${e.source}|${e.power}`);
  }
  for (const c of commands) {
    const cmd = c.command;
    if (cmd.type !== 'specialPower' || !env.silentPower(cmd.power)) continue;
    for (const id of cmd.objects) {
      if (refused.has(`${cmd.player}|${id}`) || emitted.has(`${cmd.player}|${id}|${cmd.power}`)) continue;
      out.push({ type: 'specialPowerFired', tick: c.tick, player: cmd.player, power: cmd.power, source: id } as SimEvent);
    }
  }
  return out;
}

/** One power for one side: when it first became ready, how often it fired, and the longest stretch it sat ready and unfired. */
export interface PowerUse { firstReady: number; fired: number; longestIdle: number; /** Ticks the power takes to recharge (0: unknown). */ reload: number }
/** A question the side had to answer (anti-air, a detector, a base attack): when it came up and whether it did. */
export interface UseCase { tick: number; answered: boolean }
export interface UpgradeBuy { upgrade: string; cost: number; /** Cost of the own objects the upgrade changes that stood then; -1 when the rules name none. */ worth: number }

export interface SideUse {
  /** Unit-ticks each template was alive (units and structures). */
  heldTicks: Record<string, number>;
  /** Special powers fired by an object of the template (a unit's ability use). */
  firedBy: Record<string, number>;
  powers: Record<string, PowerUse>;
  /** RU3. */
  aaCases: UseCase[];
  detectorCases: UseCase[];
  /** RU6: base attacks that began with a garrisonable structure of the side standing; `answered` = some garrison was manned during it. */
  garrisonAttacks: UseCase[];
  /** RU6: game minutes (from minute 2) with infantry and a transport both alive, and those in which infantry rode. */
  rideChances: number;
  rideMinutes: number;
  upgradeBuys: UpgradeBuy[];
  /** Purchase points left at the end of the game; null when the harness did not read them. */
  endPurchasePoints: number | null;
}
export const emptyUse = (): SideUse => ({ heldTicks: {}, firedBy: {}, powers: {}, aaCases: [], detectorCases: [], garrisonAttacks: [], rideChances: 0, rideMinutes: 0, upgradeBuys: [], endPurchasePoints: null });

interface Obj { template: string; owner: number; cost: number; facts: TemplateFacts; since: number }
interface Watch { since: number | null; armed: boolean; pending: number | null }
interface PowerWatch { readySince: number | null }
interface Attack { lastHit: number; garrisonable: boolean; manned: boolean }

export class UseTracker {
  private readonly objs = new Map<number, Obj>();
  private readonly use = new Map<number, SideUse>();
  private readonly aa = new Map<number, Watch>();
  private readonly powerWatch = new Map<string, PowerWatch>();
  private readonly stealthed = new Set<number>();
  private readonly unseen = new Map<number, number>();
  private readonly detectorPending = new Map<number, number>();
  private readonly attack = new Map<number, Attack>();
  private readonly occupancy = new Map<number, number>();
  private readonly riders = new Map<number, Set<number>>();
  private readonly rodeNow = new Set<number>();
  private readonly bought = new Set<string>();
  private lastTick = -1;

  constructor(private readonly env: UseEnv, players: readonly number[]) {
    for (const p of players) { this.use.set(p, emptyUse()); this.aa.set(p, { since: null, armed: true, pending: null }); }
  }

  private sideOf(p: number): SideUse | undefined { return this.use.get(p); }
  /** Own objects alive now that satisfy `pick`. */
  private ownAlive(p: number, pick: (f: TemplateFacts) => boolean): boolean {
    for (const o of this.objs.values()) if (o.owner === p && pick(o.facts)) return true;
    return false;
  }
  /** Cost of the aircraft alive per owner, kept as objects come and go. */
  private readonly airValue = new Map<number, number>();
  private enemyAirValue(p: number): number {
    let v = 0;
    for (const [owner, value] of this.airValue) if (owner !== p && value > 0 && this.env.relation(p, owner) === 'enemies') v += value;
    return v;
  }
  private bumpAir(o: Obj, sign: 1 | -1): void { if (o.facts.aircraft) this.airValue.set(o.owner, (this.airValue.get(o.owner) ?? 0) + sign * o.cost); }

  /** Settles every timed question up to `tick`: call before an event changes the state it reads. */
  private advance(tick: number): void {
    if (tick > this.lastTick) this.lastTick = tick;
    for (const [p, side] of this.use) {
      // RU3 anti-air: a threat stands once enemy aircraft worth AA_VALUE lived AA_ALIVE_TICKS; one case per threat (re-armed when the value drops below)
      const w = this.aa.get(p) as Watch;
      if (w.armed && w.since !== null && tick - w.since >= AA_ALIVE_TICKS) {
        const due = w.since + AA_ALIVE_TICKS;
        w.armed = false; w.since = null;
        if (this.ownAlive(p, (f) => f.antiAir)) side.aaCases.push({ tick: due, answered: true }); else w.pending = due;
      }
      if (w.pending !== null) {
        if (this.ownAlive(p, (f) => f.antiAir)) { side.aaCases.push({ tick: w.pending, answered: true }); w.pending = null; }
        else if (tick - w.pending >= AA_ANSWER_TICKS) { side.aaCases.push({ tick: w.pending, answered: false }); w.pending = null; }
      }
      // RU3 detector: the first damage from an attacker that was stealthed
      const u = this.detectorPending.get(p);
      if (u !== undefined) {
        if (this.ownAlive(p, (f) => f.detector)) { side.detectorCases.push({ tick: u, answered: true }); this.detectorPending.delete(p); }
        else if (tick - u >= DETECTOR_ANSWER_TICKS) { side.detectorCases.push({ tick: u, answered: false }); this.detectorPending.delete(p); }
      }
      // RU6: a base attack that has gone quiet is over
      const a = this.attack.get(p);
      if (a !== undefined && tick - a.lastHit > ATTACK_GAP_TICKS) this.closeAttack(p, side, a);
    }
  }
  /** After an event: starts or ends the clock of an aircraft threat at the tick the enemy aircraft's worth crossed the line. */
  private observe(tick: number): void {
    for (const p of this.use.keys()) {
      const w = this.aa.get(p) as Watch;
      if (this.enemyAirValue(p) < AA_VALUE) { w.since = null; w.armed = true; } else if (w.armed && w.since === null) w.since = tick;
    }
  }
  private closeAttack(p: number, side: SideUse, a: Attack): void {
    if (a.garrisonable) side.garrisonAttacks.push({ tick: a.lastHit, answered: a.manned });
    this.attack.delete(p);
  }

  ingest(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.tick !== this.lastTick) this.advance(e.tick);
      switch (e.type) {
        case 'objectCreated': {
          const facts = this.env.factsOf(e.template);
          if (facts.unit || facts.structure) { const o = { template: e.template, owner: e.owner, cost: this.env.costOf(e.template), facts, since: e.tick }; this.objs.set(e.id, o); this.bumpAir(o, 1); }
          break;
        }
        case 'objectDied': this.retire(e.victim, e.tick); break;
        case 'specialPowerReady': {
          const side = this.sideOf(e.player);
          if (side === undefined) break;
          const k = `${e.player}|${e.power}`;
          const w = this.powerWatch.get(k) ?? { readySince: null };
          this.powerWatch.set(k, w);
          if (w.readySince === null) w.readySince = e.tick;
          side.powers[e.power] ??= { firstReady: e.tick, fired: 0, longestIdle: 0, reload: this.env.reloadTicks(e.power) };
          break;
        }
        case 'specialPowerFired': {
          const side = this.sideOf(e.player);
          if (side === undefined) break;
          const p = (side.powers[e.power] ??= { firstReady: e.tick, fired: 0, longestIdle: 0, reload: this.env.reloadTicks(e.power) });
          p.fired++;
          const w = this.powerWatch.get(`${e.player}|${e.power}`);
          if (w?.readySince != null) { p.longestIdle = Math.max(p.longestIdle, e.tick - w.readySince); w.readySince = null; }
          const src = this.objs.get(e.source);
          if (src !== undefined) side.firedBy[src.template] = (side.firedBy[src.template] ?? 0) + 1;
          break;
        }
        case 'stealthRevealed': this.stealthed.add(e.id); break;
        case 'damaged': {
          if (e.source === null) break;
          const src = this.objs.get(e.source);
          const vic = this.objs.get(e.victim);
          if (src === undefined || vic === undefined || src.owner === vic.owner || this.env.relation(src.owner, vic.owner) !== 'enemies') break;
          if (this.stealthed.has(e.source) && !this.unseen.has(vic.owner) && this.use.has(vic.owner)) { this.unseen.set(vic.owner, e.tick); this.detectorPending.set(vic.owner, e.tick); }
          if (vic.facts.structure && this.use.has(vic.owner)) {
            const a = this.attack.get(vic.owner);
            if (a === undefined) this.attack.set(vic.owner, { lastHit: e.tick, garrisonable: this.ownAlive(vic.owner, (f) => f.garrison), manned: this.mannedNow(vic.owner) });
            else a.lastHit = e.tick;
          }
          break;
        }
        case 'garrisoned': {
          const b = this.objs.get(e.building);
          this.occupancy.set(e.building, Math.max(0, (this.occupancy.get(e.building) ?? 0) + (e.entered ? 1 : -1)));
          if (b !== undefined && e.entered) { const a = this.attack.get(b.owner); if (a !== undefined) a.manned = true; }
          break;
        }
        case 'contained': {
          const c = this.objs.get(e.container);
          const who = this.objs.get(e.passenger);
          if (c !== undefined && c.facts.transport && who?.facts.infantry === true) {
            let set = this.riders.get(e.container);
            if (set === undefined) { set = new Set<number>(); this.riders.set(e.container, set); }
            set.add(e.passenger);
            this.rodeNow.add(c.owner);
          }
          break;
        }
        case 'released': this.riders.get(e.container)?.delete(e.passenger); break;
        case 'upgradeCompleted': {
          const side = this.sideOf(e.player);
          const key = `${e.player}|${e.upgrade}`;
          if (side === undefined || e.tick <= 1 || this.bought.has(key)) break;
          const cost = this.env.upgradeCost(e.upgrade);
          if (cost <= 0) break;
          this.bought.add(key);
          const targets = new Set(this.env.upgradeTargets(e.upgrade));
          let worth = -1;
          if (targets.size > 0) { worth = 0; for (const o of this.objs.values()) if (o.owner === e.player && targets.has(o.template)) worth += o.cost; }
          side.upgradeBuys.push({ upgrade: e.upgrade, cost, worth });
          break;
        }
        default: break;
      }
      this.observe(e.tick);
    }
  }

  private retire(id: number, tick: number): void {
    const o = this.objs.get(id);
    if (o === undefined) return;
    const side = this.sideOf(o.owner);
    if (side !== undefined) side.heldTicks[o.template] = (side.heldTicks[o.template] ?? 0) + Math.max(0, tick - o.since);
    this.bumpAir(o, -1);
    this.objs.delete(id);
    this.riders.delete(id);
    this.occupancy.delete(id);
  }
  /** Some garrisonable structure of the side holds a unit now. */
  private mannedNow(p: number): boolean {
    for (const [id, o] of this.objs) if (o.owner === p && o.facts.garrison && (this.occupancy.get(id) ?? 0) > 0) return true;
    return false;
  }

  /** Closes game minute `minute` (RU6 transports): from minute 2, a minute with infantry and a transport alive is a chance, and a ride in it (or a load still aboard) answers it. */
  sampleMinute(minute: number): void {
    this.advance(minute * 60 * TPS);
    for (const [p, side] of this.use) {
      if (minute >= 2 && this.ownAlive(p, (f) => f.infantry && f.unit) && this.ownAlive(p, (f) => f.transport)) {
        side.rideChances++;
        let aboard = false;
        for (const [id, set] of this.riders) if (set.size > 0 && this.objs.get(id)?.owner === p) aboard = true;
        if (aboard || this.rodeNow.has(p)) side.rideMinutes++;
      }
    }
    this.rodeNow.clear();
  }

  /** The per-side numbers at the end of the game. `purchasePoints` is what the world says each side still holds. */
  result(endTick: number, purchasePoints: Readonly<Record<number, number>> = {}): Record<number, SideUse> {
    const end = Math.max(endTick, this.lastTick);
    this.advance(end);
    const out: Record<number, SideUse> = {};
    for (const [p, side] of this.use) {
      const a = this.attack.get(p);
      if (a !== undefined) this.closeAttack(p, side, a);
      // a question still inside its answer window when the game ended is not a case: nobody had time to answer
      for (const [k, pw] of this.powerWatch) {
        if (!k.startsWith(`${p}|`) || pw.readySince === null) continue;
        const power = side.powers[k.slice(k.indexOf('|') + 1)];
        if (power !== undefined) power.longestIdle = Math.max(power.longestIdle, end - pw.readySince);
        pw.readySince = null;
      }
      const held = { ...side.heldTicks };
      for (const o of this.objs.values()) if (o.owner === p) held[o.template] = (held[o.template] ?? 0) + Math.max(0, end - o.since);
      out[p] = { ...side, heldTicks: held, endPurchasePoints: purchasePoints[p] ?? null };
    }
    return out;
  }
}

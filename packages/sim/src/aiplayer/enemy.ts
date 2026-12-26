// The skirmish AI's enemy: re-acquired every five seconds, the enemy whose structures lie closest to our base, a crippled one (no units or no way to build) counting as
// very far (`AISkirmishPlayer::acquireEnemy`, AISkirmishPlayer.cpp:485-561; `getPlayerStructureBounds`, AIPlayer.cpp:3785). EA also adds a 500-unit penalty for a target
// another skirmish AI already has; controllers cannot see each other, so that term is left out. Docs: skirmish-ai.md.

import type { HashWriter, ObjectView, PlayerIndex, SimEvent, Vec2 } from '../contracts';
import { isAlive, isDozerTemplate, isStructure, isUnit, isV4Ruleset } from './objects';
import type { AiPlayer } from './player';
import type { TeamRef } from './behaviours';
import type { TeamInstance } from './state';
import { nearestStart, objectsOfPlayer } from './world';
import { persistClasses } from '../persist/registry';

const HUGE_DIST = 100000;
/** `m_frameToCheckEnemy`: five seconds. */
const RECHECK_TICKS = 5 * 30;
/**
 * 2050 weighted targets: each enemy's roll at match start is WEIGHT_LOW..WEIGHT_HIGH, then scaled by its distance from the base (see `roll`). The floor keeps every enemy in
 * the mix (a roll of 1 let one enemy take 98% of the attacks); the spread stays within about 3.75 to 1, as a 50/30/20 split does.
 */
const WEIGHT_LOW = 40;
const WEIGHT_HIGH = 100;
/** A wave moves on to a player other than its drawn target once that player has destroyed this share (percent) of the wave's launch strength, measured in build cost. */
const SWITCH_LOSS_PERCENT = 30;
/** ...and at least this many members: one death is noise, not heavy losses. */
const SWITCH_MIN_DEATHS = 2;

/**
 * Weighted targets (2050 only, docs/components/skirmish-ai.md "Weighted targets"). At match start every enemy gets a weight: a roll, boosted up to 1.5 times for the nearer
 * enemies. Each attack wave (an attack team's first order at an enemy) and each Comet line run draws its enemy by those weights, so over a game the attacks spread across the
 * enemies. A crippled enemy drops out of the draw while another is fit. Rolls come from the controller's own stream (`ai.rng`), so a replay and a lockstep peer agree.
 */
export class EnemyTracker {
  private enemy: PlayerIndex | null = null;
  private frameToCheck = 0;
  private starts = new Map<PlayerIndex, number>();
  /** 2050 only: whether the match-start roll has been made (`drawing`). Zero Hour and two-player games never roll, so they draw nothing. */
  private rolled = false;
  /** 2050 only: the integer weight of each enemy, from the match-start roll. */
  private weights = new Map<PlayerIndex, number>();
  /** 2050 only: the enemy the current Comet line run aims at; null between runs. */
  private airEnemy: PlayerIndex | null = null;

  constructor(private readonly ai: AiPlayer) {}

  update(): void {
    if (!this.rolled && this.drawing()) this.roll();
    if (this.ai.tick >= this.frameToCheck) {
      this.frameToCheck = this.ai.tick + RECHECK_TICKS;
      this.acquire();
    }
  }

  /** The 2050 factions only (the rule `base/index.ts` uses): Zero Hour keeps EA's nearest-enemy choice and draws nothing. */
  weighted(): boolean {
    return isV4Ruleset(this.ai.w.content) && this.ai.def.faction.startsWith('u2050.');
  }
  /** A weighted draw is needed: 2050 with two or more enemies. A two-player game has one enemy, which is every draw, so it keeps no state and hashes as before. */
  private drawing(): boolean {
    return this.weighted() && this.enemies().length >= 2;
  }

  /**
   * The enemy an attack team is aimed at, for the approach paths and the attack areas it is ordered to. Zero Hour and the default team: `current()`, as before. A 2050 team
   * draws once, at its first order at an enemy (that is its wave), and keeps the enemy until that one is crippled or gone; then it draws again.
   */
  waveTarget(team: TeamRef): PlayerIndex | null {
    if (team === 'default' || !this.drawing()) return this.current();
    if (team.waveTarget !== undefined && this.fit(team.waveTarget)) return team.waveTarget;
    const drawn = this.draw();
    if (drawn === null) return null;
    team.waveTarget = drawn;
    this.startWave(team);
    return drawn;
  }

  /** A wave begins: its launch strength is the build cost of the team's members now (kept per member, so a death can be priced later). */
  private startWave(team: TeamInstance): void {
    const roster: [number, number][] = [];
    let launch = 0;
    for (const o of this.ai.teams.liveMembers(team)) {
      const cost = this.ai.w.queries.calcCostToBuild(this.ai.player, o.template);
      roster.push([o.id, cost]);
      launch += cost;
    }
    team.wave = { launch, roster, lost: [], switched: false };
  }

  /**
   * Wave switch (2050, docs "Weighted targets"): a member of a wave that dies is priced and charged to the owner of its killer. Once a player other than the wave's target has
   * destroyed `SWITCH_LOSS_PERCENT` of the wave's launch strength and at least `SWITCH_MIN_DEATHS` members, the wave's target becomes that player for the rest of the wave (once per wave, and only while some of the wave is still alive), and the team's script is sent
   * back to its approach step so the team heads for the new target at once (`RuleEngine.restartApproach`). Deaths come from the previous step's events; a death with no known killer
   * is charged to nobody.
   */
  noteEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type !== 'objectDied') continue;
      const victim = e.victim;
      for (const team of this.ai.teams.instances) {
        const wave = team.wave;
        if (wave === undefined || team.waveTarget === undefined) continue;
        const at = wave.roster.findIndex((r) => r[0] === victim);
        if (at < 0) continue;
        const cost = (wave.roster.splice(at, 1)[0] as [number, number])[1];
        const by = e.killer === null ? undefined : this.ai.w.get(e.killer)?.owner;
        if (by === undefined || by === team.waveTarget || !this.isEnemy(by)) break;
        let row = wave.lost.find((l) => l[0] === by);
        if (row === undefined) {
          row = [by, 0, 0];
          wave.lost.push(row);
        }
        row[1] += cost;
        row[2]++;
        if (!wave.switched && wave.roster.length > 0 && wave.launch > 0 && row[2] >= SWITCH_MIN_DEATHS && row[1] * 100 >= wave.launch * SWITCH_LOSS_PERCENT && this.fit(by)) {
          wave.switched = true;
          team.waveTarget = by;
          this.ai.rules.restartApproach(team);
        }
        break;
      }
    }
  }

  /** The enemy the Comet's line run aims at (the most valuable cluster is then taken within that enemy). Kept until `endAirWave`; in 2050 only, null in Zero Hour. */
  airTarget(): PlayerIndex | null {
    if (!this.weighted()) return null;
    if (!this.drawing()) return this.draw();
    if (this.airEnemy !== null && this.fit(this.airEnemy)) return this.airEnemy;
    this.airEnemy = this.draw();
    return this.airEnemy;
  }
  /** A line run was ordered, or the drawn enemy has nothing to aim at: the next `airTarget` draws again. */
  endAirWave(): void {
    this.airEnemy = null;
  }

  /** The match-start roll (2050, two or more enemies): an integer weight per enemy, lower for the farther ones. */
  private roll(): void {
    this.rolled = true;
    const ai = this.ai;
    const enemies = this.enemies();
    let far = 1;
    const dist = new Map<PlayerIndex, number>();
    for (const p of enemies) {
      const c = this.structureCenter(p) ?? { x: 0, y: 0 };
      const d = Math.sqrt((c.x - ai.base.center.x) * (c.x - ai.base.center.x) + (c.y - ai.base.center.y) * (c.y - ai.base.center.y));
      dist.set(p, d);
      if (d > far) far = d;
    }
    for (const p of enemies) {
      const roll = ai.rng.int(WEIGHT_LOW, WEIGHT_HIGH);
      // the nearest enemy (distance 0) counts 1.5 times the farthest (distance `far`): 3 x far - d over 2 x far
      this.weights.set(p, Math.floor((roll * (3 * far - (dist.get(p) as number))) / far));
    }
  }

  /** A draw by weight among the enemies still in the fight; a crippled one only when no other is fit. Null when no enemy has anything left. */
  private draw(): PlayerIndex | null {
    const live = this.enemies().filter((p) => this.hasAnyObjects(p));
    if (live.length === 0) return null;
    if (live.length === 1) return live[0] as PlayerIndex;
    const fit = live.filter((p) => !this.crippled(p));
    const pool = fit.length > 0 ? fit : live;
    let total = 0;
    for (const p of pool) total += this.weights.get(p) ?? 1;
    let x = this.ai.rng.int(0, total - 1);
    for (const p of pool) {
      x -= this.weights.get(p) ?? 1;
      if (x < 0) return p;
    }
    return pool[pool.length - 1] as PlayerIndex;
  }

  /** Still a target: an enemy with something left that is not crippled. */
  private fit(p: PlayerIndex): boolean {
    return this.isEnemy(p) && this.hasAnyObjects(p) && !this.crippled(p);
  }
  private crippled(p: PlayerIndex): boolean {
    return !this.hasAnyUnits(p) || !this.hasAnyBuildFacility(p);
  }
  private isEnemy(p: PlayerIndex): boolean {
    return p !== this.ai.player && p > 0 && p < this.ai.w.players.length && this.ai.w.relationship(this.ai.player, p) === 'enemies';
  }
  private enemies(): PlayerIndex[] {
    const out: PlayerIndex[] = [];
    for (let i = 1; i < this.ai.w.players.length; i++) if (this.isEnemy(i)) out.push(i);
    return out;
  }

  /** The player the AI is attacking: the acquired enemy, else the first human player (`getSkirmishEnemyPlayer`), else any enemy. */
  current(): PlayerIndex | null {
    if (this.enemy !== null) return this.enemy;
    const w = this.ai.w;
    for (let i = 1; i < w.players.length; i++) {
      if (i !== this.ai.player && w.players[i]?.type === 'human' && w.relationship(this.ai.player, i) === 'enemies') return i;
    }
    for (let i = 1; i < w.players.length; i++) if (i !== this.ai.player && w.relationship(this.ai.player, i) === 'enemies') return i;
    return null;
  }

  hasAnyUnits(player: PlayerIndex): boolean {
    for (const o of objectsOfPlayer(this.ai, player)) if (isUnit(o) && !isStructure(o)) return true;
    return false;
  }
  hasAnyObjects(player: PlayerIndex): boolean {
    for (const o of objectsOfPlayer(this.ai, player)) if (!o.template.kinds.includes('projectile') && !o.template.kinds.includes('inert') && !o.template.kinds.includes('mine')) return true;
    return false;
  }
  /** A structure that produces, or a dozer: something to rebuild an army with. */
  hasAnyBuildFacility(player: PlayerIndex): boolean {
    for (const o of objectsOfPlayer(this.ai, player)) if (isAlive(o) && ((isStructure(o) && o.slots.production !== undefined) || isDozerTemplate(o.template))) return true;
    return false;
  }

  private acquire(): void {
    const ai = this.ai;
    if (this.enemy !== null) {
      const inBadShape = !this.hasAnyUnits(this.enemy) || !this.hasAnyBuildFacility(this.enemy);
      if (!inBadShape) return;
    }
    let best: PlayerIndex | null = null;
    let bestD = HUGE_DIST * HUGE_DIST;
    for (let i = 1; i < ai.w.players.length; i++) {
      if (i === ai.player || ai.w.relationship(ai.player, i) !== 'enemies') continue;
      if (!this.hasAnyObjects(i)) continue; // not much of an enemy
      const inBadShape = !this.hasAnyUnits(i) || !this.hasAnyBuildFacility(i);
      const c = this.structureCenter(i) ?? { x: 0, y: 0 };
      let d = (c.x - ai.base.center.x) * (c.x - ai.base.center.x) + (c.y - ai.base.center.y) * (c.y - ai.base.center.y);
      if (inBadShape) d = HUGE_DIST * HUGE_DIST * 0.5; // a crippled enemy: concentrate on the others
      if (d < bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best !== null) this.enemy = best;
  }

  /** The middle of the box round a player's structure positions (0, 0 when it has none), as `getPlayerStructureBounds` gives it. */
  structureCenter(player: PlayerIndex | null): Vec2 | null {
    if (player === null) return null;
    let loX = 0;
    let loY = 0;
    let hiX = 0;
    let hiY = 0;
    let first = true;
    for (const o of objectsOfPlayer(this.ai, player)) {
      if (!isStructure(o)) continue;
      if (first) {
        loX = hiX = o.pos.x;
        loY = hiY = o.pos.y;
        first = false;
      } else {
        if (o.pos.x < loX) loX = o.pos.x;
        if (o.pos.y < loY) loY = o.pos.y;
        if (o.pos.x > hiX) hiX = o.pos.x;
        if (o.pos.y > hiY) hiY = o.pos.y;
      }
    }
    return { x: loX + (hiX - loX) / 2, y: loY + (hiY - loY) / 2 };
  }

  /** The zero-based start position of the current enemy (the start waypoint nearest its command centre, else its first structure), or -1. */
  startIndex(): number {
    return this.startIndexOf(this.current());
  }

  /** `startIndex` for a given player (the weighted attack target of a team, or the current enemy). */
  startIndexOf(p: PlayerIndex | null): number {
    if (p === null) return -1;
    const known = this.starts.get(p);
    if (known !== undefined) return known;
    const mine: readonly ObjectView[] = objectsOfPlayer(this.ai, p);
    const anchor = mine.find((o) => o.template.kinds.includes('commandCenter')) ?? mine.find((o) => isStructure(o)) ?? mine[0];
    if (anchor === undefined) return -1;
    const index = nearestStart(this.ai.w, { x: anchor.pos.x, y: anchor.pos.y });
    this.starts.set(p, index);
    return index;
  }

  writeHash(h: HashWriter): void {
    h.i32(this.enemy ?? -1);
    h.f64(this.frameToCheck);
    // 2050 weighted targets: written only once a roll or a line run exists, so Zero Hour and two-player games hash as before
    if (this.rolled || this.airEnemy !== null) {
      h.bool(this.rolled);
      h.u32(this.weights.size);
      for (const k of [...this.weights.keys()].sort((a, b) => a - b)) {
        h.u32(k);
        h.i32(this.weights.get(k) as number);
      }
      h.i32(this.airEnemy ?? -1);
    }
    h.u32(this.starts.size);
    for (const k of [...this.starts.keys()].sort((a, b) => a - b)) {
      h.u32(k);
      h.i32(this.starts.get(k) as number);
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(EnemyTracker);

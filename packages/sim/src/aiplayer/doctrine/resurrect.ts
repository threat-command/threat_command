// The Nomad's Resurrect rule (FI-6c-AI R4, docs/plans/fi-6c-ai.md; the power is scrap/resurrect.ts, docs/components/resurrect.md). A doctrine pass (passes.ts), a mission:
//
//   start   a Nomad (the `resurrect` component) that is free, whose power is ready and that is not in a jet-pack flight picks the most costly wreck of a ground vehicle within `RANGE` of it
//           (the `refuseKinds` of its own config are left alone: a structure, a hero, an aircraft, so a Hub wreck is ignored; a hitched wreck is too), that no armed enemy stands within
//           `DANGER` of. Ties go to the lower id. Looked at once in `SCAN_TICKS`, at the Nomad's own offset.
//   walk    the Nomad is ordered to the wreck. From within the power's range, and only when the sim's own verdict accepts the wreck, it stops and presses.
//   channel the Nomad is reserved (`holds`: no team order reaches it) while the power channels. The mission ends when the channel does (the wreck rebuilt, or the channel broken), and the
//           Nomad goes back to its team's order (`ctx.rejoin`).
//
// The mission is dropped after `MISSION_TICKS`, when the wreck is gone before the press, or when the sim refuses the press (the Nomad then waits `COOLDOWN_TICKS` before another mission).
// Plain data and + - * / only; no random draw. State is saved and hashed only while a mission or a cooldown is open.

import type { HashWriter, ObjectId, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { canResurrectTemplate } from '../../scrap/resurrect';
import type { ResurrectConfig } from '@threat-command/packs/sim';
import { isAlive, isUnit } from '../objects';
import { capabilityOf } from './capability';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { enemyObjects, perceives } from './threat';

/** A wreck is looked for within this distance of the Nomad. */
export const RANGE = 300;
/** A wreck with an armed enemy this close is left alone. */
export const DANGER = 250;
/** A mission that has lasted this long is dropped (the walk, the 5 s channel and slack). */
export const MISSION_TICKS = 450;
/** Ticks the sim has to start the channel after the press before it is read as not running. */
export const PRESS_GRACE = 4;
/** A Nomad whose press was refused is not given a mission for this long. */
export const COOLDOWN_TICKS = 300;
/** The Nomad's scan interval (ticks). */
const SCAN_TICKS = 15;

interface Mission {
  unit: ObjectId;
  wreck: ObjectId;
  start: number;
  /** The tick of the press, or -1 while the Nomad is still walking. */
  pressed: number;
}
interface Cooldown { unit: ObjectId; until: number }

interface WreckView { readonly towedBy: number; readonly deadTemplate: string | null }
const wreckBodyOf = (o: ObjectView): WreckView | undefined => o.components.find((c) => c.type === 'wreck') as unknown as WreckView | undefined;
const resurrectCfg = (o: ObjectView): ResurrectConfig | undefined => (o.template.components.find((c) => c.type === 'resurrect') as unknown as { config?: ResurrectConfig } | undefined)?.config;
const channelling = (o: ObjectView): boolean => ((o.components.find((c) => c.type === 'resurrect') as unknown as { target?: number } | undefined)?.target ?? 0) !== 0;
const flying = (o: ObjectView): boolean => (o.components.find((c) => c.type === 'jetPack') as unknown as { flying?(): boolean } | undefined)?.flying?.() === true;
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

export class ResurrectPass implements DoctrinePass {
  readonly name = 'resurrect';
  private open: Mission[] = [];
  private cooldowns: Cooldown[] = [];

  holds(id: ObjectId): boolean {
    return this.open.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.open.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  update(ctx: PassContext): void {
    this.cooldowns = this.cooldowns.filter((c) => c.until > ctx.tick);
    if (this.open.length > 0) this.advance(ctx);
    this.start(ctx);
  }

  private drop(m: Mission): void {
    this.open = this.open.filter((x) => x !== m);
  }

  /** Ends a mission, and sends the Nomad back to its team's order. */
  private end(ctx: PassContext, m: Mission, refused: boolean): void {
    this.drop(m);
    if (refused) this.cooldowns.push({ unit: m.unit, until: ctx.tick + COOLDOWN_TICKS });
    const nomad = ctx.ai.tv.mineById.get(m.unit);
    if (nomad !== undefined && isAlive(nomad)) ctx.rejoin(nomad.id);
  }

  private advance(ctx: PassContext): void {
    const ai = ctx.ai;
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) {
      const nomad = ai.tv.mineById.get(m.unit);
      if (nomad === undefined || !isAlive(nomad) || nomad.containedBy !== null || isDisabled(nomad)) { this.drop(m); continue; }
      const cfg = resurrectCfg(nomad);
      if (cfg === undefined || ctx.tick - m.start >= MISSION_TICKS) { this.end(ctx, m, false); continue; }
      if (ctx.refused(m.unit)) { this.end(ctx, m, true); continue; }
      if (m.pressed >= 0) {
        // the channel is over when the component no longer channels (the wreck rebuilt, or the channel broken), once the sim has had a moment to take the press
        if (ctx.tick - m.pressed >= PRESS_GRACE && !channelling(nomad)) this.end(ctx, m, false);
        continue;
      }
      const wreck = ai.w.get(m.wreck);
      const body = wreck === undefined ? undefined : wreckBodyOf(wreck);
      if (wreck === undefined || !isAlive(wreck) || body === undefined || body.towedBy !== 0) { this.end(ctx, m, false); continue; }
      const reach = cfg.range - 10;
      if (dist2(nomad.pos, wreck.pos) <= reach * reach) {
        const power = cfg.specialPower;
        if (power === null || ai.w.queries.powerTargetVerdict(ai.player, nomad, power, wreck) !== null) { this.end(ctx, m, true); continue; }
        ctx.issue({ type: 'stop', player: ai.player, objects: [nomad.id] });
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [nomad.id], power, target: wreck.id });
        m.pressed = ctx.tick;
      } else if ((nomad.id + ctx.tick) % SCAN_TICKS === 0 && nomad.slots.ai?.isIdle() === true) {
        ctx.issue({ type: 'move', player: ai.player, objects: [nomad.id], to: { x: Math.round(wreck.pos.x), y: Math.round(wreck.pos.y) } });
      }
    }
  }

  private start(ctx: PassContext): void {
    const ai = ctx.ai;
    const free: { nomad: ObjectView; cfg: ResurrectConfig; power: string }[] = [];
    for (const u of ai.tv.mine) {
      const cfg = resurrectCfg(u);
      if (cfg === undefined || cfg.specialPower === null || (u.id + ctx.tick) % SCAN_TICKS !== 0) continue;
      if (!isUnit(u) || !isAlive(u) || u.containedBy !== null || isDisabled(u) || this.holds(u.id) || this.cooldowns.some((c) => c.unit === u.id) || flying(u) || channelling(u)) continue;
      let ready = false;
      for (const slot of ai.w.powers.modulesOf(ai.player, cfg.specialPower)) if (slot.object.id === u.id && slot.isReady()) ready = true;
      if (ready) free.push({ nomad: u, cfg, power: cfg.specialPower });
    }
    if (free.length === 0) return;
    free.sort((a, b) => a.nomad.id - b.nomad.id);
    const wrecks = [...ai.w.objects()].filter((o) => isAlive(o) && wreckBodyOf(o) !== undefined).sort((a, b) => a.id - b.id);
    if (wrecks.length === 0) return;
    const armed = enemyObjects(ai).filter((o) => perceives(o) && capabilityOf(o.template, ai.w.content).weapons.length > 0);
    const taken = new Set(this.open.map((m) => m.wreck));
    for (const { nomad, cfg, power } of free) {
      let best: ObjectView | null = null;
      let bestCost = -1;
      for (const w of wrecks) {
        const body = wreckBodyOf(w) as WreckView;
        if (body.towedBy !== 0 || body.deadTemplate === null || taken.has(w.id) || dist2(w.pos, nomad.pos) > RANGE * RANGE) continue;
        const t = ai.w.content.template(body.deadTemplate);
        if (t === undefined || !canResurrectTemplate(t, cfg)) continue;
        if (armed.some((e) => dist2(e.pos, w.pos) <= DANGER * DANGER)) continue;
        // the verdict also takes the distance, so it speaks only for a wreck already in the power's range; the rest is asked again on arrival
        if (dist2(nomad.pos, w.pos) <= cfg.range * cfg.range && ai.w.queries.powerTargetVerdict(ai.player, nomad, power, w) !== null) continue;
        const cost = ai.w.queries.calcCostToBuild(ai.player, t);
        if (cost > bestCost) { best = w; bestCost = cost; }
      }
      if (best === null) continue;
      taken.add(best.id);
      this.open.push({ unit: nomad.id, wreck: best.id, start: ctx.tick, pressed: -1 });
      ctx.issue({ type: 'move', player: ai.player, objects: [nomad.id], to: { x: Math.round(best.pos.x), y: Math.round(best.pos.y) } });
    }
  }

  writeHash(h: HashWriter): void {
    if (this.open.length === 0 && this.cooldowns.length === 0) return;
    h.u32(this.open.length);
    for (const m of [...this.open].sort((a, b) => a.unit - b.unit)) { h.u32(m.unit); h.u32(m.wreck); h.i32(m.start); h.i32(m.pressed); }
    h.u32(this.cooldowns.length);
    for (const c of this.cooldowns) { h.u32(c.unit); h.i32(c.until); }
  }
}
persistClasses(ResurrectPass);

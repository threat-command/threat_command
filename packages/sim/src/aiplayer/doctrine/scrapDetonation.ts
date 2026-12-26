// Scrap Detonation as an attack (docs/plans/2050-generals-fray-build.md 1.6, F10; the power is combat/scrapDetonation.ts): the Ghost Cell capstone that blows every wreck within a radius of a point, each blast
// hurting enemies only.
//
// The rule: a ready module of a `scrapDetonation` power looks, once in `SCAN_TICKS` at its own offset, at every wreck (an object with the `wreck` component, a Scrap Rain pile included). A wreck is a
// candidate centre. The worth of a centre is the build cost of the enemy objects that stand within the blast radius of at least one wreck that lies within the power's radius of it (what the blasts would
// hurt). The best centre is pressed when it is worth at least `DETONATE_VALUE`; ties go to the lowest wreck id. The press goes through the sim's verdict first. Wrecks alone are never worth a press:
// the power's reload is no reason to fire it.
//
// Stateless (no field, nothing hashed or saved beyond the class registration); no random draw; wrecks and enemies in ascending id order, distances compared squared.

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** The press is worth it when the enemy value the blasts reach is at least this (credits): about one tank. */
export const DETONATE_VALUE = 500;
/** The power's radius and blast radius when the module's config names none (the design's numbers). */
const DEFAULT_RADIUS = 250;
const DEFAULT_BLAST = 50;

const byId = (a: ObjectView, b: ObjectView): number => a.id - b.id;
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const isWreck = (o: ObjectView): boolean => o.components.some((c) => c.type === 'wreck');
const disabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

/** The module's `radius` and `damageRadius`, from its component config. */
function radiiOf(src: ObjectView): { radius: number; blast: number } {
  const c = src.template.components.find((x) => x.type === 'power.scrapDetonation') as unknown as { config?: { radius?: number; damageRadius?: number } } | undefined;
  return { radius: c?.config?.radius ?? DEFAULT_RADIUS, blast: c?.config?.damageRadius ?? DEFAULT_BLAST };
}

/** The best centre: a wreck, with the enemy value the blasts of the wrecks within `radius` of it reach, or null when none reaches `DETONATE_VALUE`. Both lists are in ascending id order. */
export function bestDetonation(wrecks: readonly ObjectView[], foes: readonly ObjectView[], radius: number, blast: number, costOf: (o: ObjectView) => number): { at: Vec2; value: number } | null {
  // the wrecks each enemy stands beside (inside a blast radius)
  const beside = foes.map((f) => wrecks.filter((w) => dist2(w.pos, f.pos) <= blast * blast));
  let best: { at: Vec2; value: number } | null = null;
  for (const c of wrecks) {
    let value = 0;
    for (let i = 0; i < foes.length; i++) {
      if (beside[i]!.some((w) => dist2(w.pos, c.pos) <= radius * radius)) value += costOf(foes[i]!);
    }
    if (value >= DETONATE_VALUE && (best === null || value > best.value)) best = { at: { x: c.pos.x, y: c.pos.y }, value };
  }
  return best;
}

/** The pass: see the file header. */
export class ScrapDetonationPass implements DoctrinePass {
  readonly name = 'scrapDetonation';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    let wrecks: ObjectView[] | null = null;
    let foes: ObjectView[] | null = null;
    const sciences = ai.w.players[ai.player]?.sciences;
    const defs = [...ai.w.content.specialPowers.values()].filter((d) => d.power === 'scrapDetonation').sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue;
      for (const slot of [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id)) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || disabled(src)) continue;
        wrecks ??= [...ai.w.objects()].filter((o) => isAlive(o) && isWreck(o)).sort(byId);
        if (wrecks.length === 0) return;
        foes ??= this.foes(ai);
        if (foes.length === 0) return;
        const { radius, blast } = radiiOf(src);
        // persist: cache - the cost of each foe, local to this one scan (nothing outlives the call)
        const costs = new Map<ObjectId, number>();
        const costOf = (e: ObjectView): number => {
          let c = costs.get(e.id);
          if (c === undefined) {
            c = ai.w.queries.calcCostToBuild(e.owner, e.template);
            costs.set(e.id, c);
          }
          return c;
        };
        const best = bestDetonation(wrecks, foes, radius, blast, costOf);
        if (best === null || ai.w.queries.powerTargetVerdict(ai.player, src, def.id, best.at) !== null) continue;
        ctx.issue({ type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: best.at });
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'scrapDetonation', source: src.id });
      }
    }
  }

  /** The enemy objects a blast can hurt: alive, finished, not wrecks or projectiles, not inside anything. Ascending id. */
  private foes(ai: AiPlayer): ObjectView[] {
    const out: ObjectView[] = [];
    for (const o of ai.w.objects()) {
      if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
      if (!isAlive(o) || isUnderConstruction(o) || o.template.kinds.includes('projectile') || o.containedBy !== null || isWreck(o)) continue;
      out.push(o);
    }
    return out.sort(byId);
  }

  /** Stateless: nothing to hash while idle, or ever. */
  writeHash(_h: HashWriter): void {}

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(ScrapDetonationPass);

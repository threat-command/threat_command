// The Jack's Override rule (FI-6c-AI R3, docs/plans/fi-6c-ai.md, docs/components/blink-override.md): the most costly enemy `machine` within the Override range that the power's own verdict accepts.
// The verdict is what keeps crewed units out (they have no `machine` kind), so the rule never names a unit. It presses while the Jack's wave is engaged, or when the Jack is still (it is stealthed
// then) and the target is in range. A pass of the seam (passes.ts): it keeps no state, so it writes nothing to the hash, reserves no unit and draws no random number.
import type { ObjectView, SpecialPowerDef } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import { shieldHides } from '../world';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { SCAN_TICKS } from './abilities';
import { perceives } from './threat';
import type { HashWriter } from '../../contracts';

const POWER = 'jackOverride';

const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const rangeOf = (src: ObjectView): number => (src.template.components.find((c) => c.type === 'override')?.config as { range?: number } | undefined)?.range ?? 0;
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

export class JackOverridePass implements DoctrinePass {
  readonly name = 'jackOverride';

  update(ctx: PassContext): void {
    const ai = ctx.ai;
    const defs: SpecialPowerDef[] = [...ai.w.content.specialPowers.values()].filter((d) => d.power === POWER).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const def of defs) {
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + ctx.tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id)) continue;
        if (!isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        const brain = src.slots.ai;
        const fighting = brain !== undefined && (brain.engagedVictim !== undefined ? brain.engagedVictim() : (brain.currentVictim?.() ?? null)) != null;
        const still = brain === undefined || brain.isIdle();
        if (!fighting && !still) continue;
        const range = rangeOf(src);
        let best: ObjectView | null = null;
        let bestCost = -1;
        for (const o of [...ai.w.objects()].sort((a, b) => a.id - b.id)) {
          if (o.owner === ai.player || o.owner === 0 || !isUnit(o) || !isAlive(o) || isUnderConstruction(o) || !perceives(o)) continue;
          if (ai.w.relationship(ai.player, o.owner) !== 'enemies' || dist2(o.pos, src.pos) > range * range) continue;
          if (shieldHides(ai, o) || ai.w.queries.powerTargetVerdict(ai.player, src, def.id, o) !== null) continue;
          const c = ai.w.queries.calcCostToBuild(o.owner, o.template);
          if (c > bestCost) { best = o; bestCost = c; }
        }
        if (best !== null) ctx.issue({ type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, target: best.id });
      }
    }
  }

  writeHash(_h: HashWriter): void {}
  holds(): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(JackOverridePass);

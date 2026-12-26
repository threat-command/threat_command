// An object of an AI team that is replaced by another (FI-6b-8: a Hive that unpacks into a Drill Yard, docs/components/pack-unpack.md) leaves its team on purpose: the team is not told a member died,
// its on-unit-destroyed script does not run, and the other members stay. The wave rule that sends the infantry on is 6b-AI.
import { describe, expect, it } from 'vitest';
import { replaceObject } from '../../src/upgrades/replaceObject';
import { act, cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const RANGER = 'fx.Ranger';
const lost = script('Lost', { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', 'Lost', 1)] });

function setup() {
  const objects: HarnessOptions['objects'] = [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], [RANGER, 2, 1000, 1000], [RANGER, 2, 1010, 1000], [RANGER, 2, 1020, 1000]];
  const h = harness(def({ teams: [teamDef('T', { onUnitDestroyed: 'Lost' })], scripts: [lost] }), { objects, passEvents: true });
  h.tick(1);
  const inst = h.ai.teams.createInstance(0, true);
  inst.created = true;
  const rangers = [...h.world.objects()].filter((o) => o.template.id === RANGER && o.owner === 2);
  for (const o of rangers) h.ai.teams.join(inst, o.id);
  h.tick(2);
  return { h, inst, rangers };
}

describe('a team member that is replaced', () => {
  it('leaves its team without a death: the Lost script does not run, the two others stay, and the new object is on no team', () => {
    const { h, inst, rangers } = setup();
    const first = rangers[0]!;
    expect(inst.members).toHaveLength(3);
    const made = replaceObject(h.world, first, 'fx.Dozer', { announce: true });
    expect(made).toBeDefined();
    const seen = h.w.events.length;
    h.w.step(); // the world step that emits the event; the AI update of the next tick is handed it as the previous step's events
    const ev = h.w.events.slice(seen);
    expect(ev.filter((e) => e.type === 'objectReplaced')).toHaveLength(1);
    h.ctxEvents.push(...ev);
    h.tick(2);
    expect(inst.members).toEqual([rangers[1]!.id, rangers[2]!.id]);
    expect(h.ai.teams.memberOf.has(first.id)).toBe(false);
    expect(h.ai.teams.memberOf.has((made as { id: number }).id)).toBe(false);
    expect(h.ai.rules.getCounter('Lost')).toBe(0);
  });

  it('a real death of a member still runs the Lost script (the same setup without the replacement)', () => {
    const { h, rangers } = setup();
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [rangers[0]!.id] });
    h.tick(3);
    expect(h.ai.rules.getCounter('Lost')).toBe(1);
  });
});

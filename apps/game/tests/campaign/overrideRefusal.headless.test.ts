// Kaiya's playtest of 2.1: "'Invalid target' toast fires right after a successful Override". Override goes to every selected Jack; the first took the hauler and each of the others was refused a target
// that was now the player's own. A press that worked raises no refusal; one that no Jack could carry out still does.
import { describe, expect, it } from 'vitest';
import type { World } from '@threat-command/sim';
import { startMission } from './missionHost';
import { ID, JACK, OVERRIDE } from './fiveFingersDriver';

type Emitted = Parameters<World['emit']>[0];

describe('Five Fingers: Override pressed with a group of Jacks', () => {
  it('raises no refusal when one Jack takes the vehicle, and says "invalid target" when none can', async () => {
    const run = await startMission(ID, { difficulty: 'normal' });
    const { host, world } = run;
    const seen: Emitted[] = [];
    const emit = world.emit.bind(world);
    world.emit = (e) => { seen.push(e); emit(e); };
    for (let i = 0; i < 60; i++) host.stepOnce();
    for (const o of [...world.objects()]) if (o.owner === 3 && o.template.kinds.includes('infantry')) world.destroy(o.id);
    const jacks = world.objects().filter((o) => o.owner === 1 && o.template.id === JACK);
    expect(jacks).toHaveLength(6);
    const hauler = world.objects().find((o) => o.owner === 3 && o.template.id === 'u2050.Hauler' && Math.hypot(o.pos.x - 2400, o.pos.y - 3540) < 300)!;
    // walk up to the hauler; the Override's first recharge ends at 0:45
    host.handle({ t: 'command', command: { type: 'move', player: 1, objects: jacks.map((j) => j.id), to: { x: hauler.pos.x + 60, y: hauler.pos.y + 30 } } });
    for (let i = 0; i < 1700; i++) host.stepOnce();
    const press = (): Emitted[] => {
      seen.length = 0;
      host.handle({ t: 'command', command: { type: 'specialPower', player: 1, objects: jacks.map((j) => j.id), power: OVERRIDE, target: hauler.id } as never });
      for (let i = 0; i < 30; i++) host.stepOnce();
      return seen.filter((e) => e.type === 'commandRejected');
    };
    expect(press()).toEqual([]);
    expect(world.get(hauler.id)?.owner).toBe(1);
    // the same press again: the hauler is the player's now, so no Jack can, and the refusal is said
    expect(press().map((e) => (e as { reason: string }).reason)).toContain('invalidTarget');
  }, 120_000);
});

// The Act 3 playtest, headless on the page's start path: 3.3 opens on the player's army, its "one down" lines are not said when both Assemblers are gone, and 3.5 keeps enemy power hacks off the first Deep Bore shot.
import { describe, expect, it } from 'vitest';
import { startMission } from './missionHost';
import { startMissionDebug } from './missionDebug';
import { owned } from './missionDriver';
import { assemblers } from './theLineDriver';
import type { SimEvent } from '@threat-command/sim';
import type { FromSim } from '../../src/sim/protocol';

describe('Act 3 playtest', () => {
  it('3.3 opens on the army, and no camera action moves the view in the first 30 seconds', async () => {
    const run = await startMission('the-line', { difficulty: 'normal' });
    const ready = run.messages.find((m): m is Extract<FromSim, { t: 'ready' }> => m.t === 'ready');
    const focus = ready!.skirmish!.focus;
    const army = owned(run, 1);
    const x = army.reduce((n, o) => n + o.pos.x, 0) / army.length, y = army.reduce((n, o) => n + o.pos.y, 0) / army.length;
    expect(Math.hypot(focus.x - x, focus.y - y)).toBeLessThan(200);
    for (let t = 0; t < 30 * 30; t++) run.host.stepOnce();
    expect(run.contact.cameras).toEqual([]);
  }, 120_000);

  // the teams start in file order, asmA first, so of the two Assemblers the lower id is the Drone Tower branch's
  it.each(['normal', 'hard'] as const)('3.5 %s: no power hack lands on the person from 4:45 to 5:45, and hacks land before and after it', async (difficulty) => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug('deep-bore', { difficulty, autopilot: true, general: 'standard' }, events);
    for (let t = 0; t < 11 * 60 * 30; t++) run.host.stepOnce();
    const hacks = events.flatMap((e) => (e.type === 'hackIncoming' && e.target === 1 && e.category === 'power' ? [e.tick / 30] : []));
    process.stderr.write(`[deep-bore hacks ${difficulty}] ${hacks.map((s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`).join(' ')}\n`);
    expect(hacks.filter((s) => s >= 285 && s < 345)).toEqual([]);
    expect(hacks.some((s) => s < 285)).toBe(true);
    expect(hacks.some((s) => s >= 345)).toBe(true);
  }, 900_000);

  it.each([[0, 'westDown'], [1, 'southDown']] as const)('3.3, Assembler %i dead: "%s" is said while the other lives, and no such line when the second dies', async (first, line) => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug('the-line', { difficulty: 'normal' }, events);
    const said = (): string[] => events.flatMap((e) => (e.type === 'missionSay' ? [e.line] : []));
    for (let t = 0; t < 60; t++) run.host.stepOnce();
    const ids = assemblers(run).map((o) => o.id).sort((a, b) => a - b);
    expect(ids).toHaveLength(2);
    run.world.enqueue({ type: 'debug.kill', player: 1, objects: [ids[first]!] });
    for (let t = 0; t < 300; t++) run.host.stepOnce();
    expect(said()).toContain(line);
    run.world.enqueue({ type: 'debug.kill', player: 1, objects: [ids[1 - first]!] });
    for (let t = 0; t < 300; t++) run.host.stepOnce();
    expect(said()).toContain('won');
    expect(said().filter((l) => l === 'westDown' || l === 'southDown')).toEqual([line]);
  }, 120_000);
});

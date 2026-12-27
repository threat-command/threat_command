// What players reported of the campaign, headless on the page's start path: 4.1's first Core (4rrr58xj20vy: a gun over the ground beside the start, and a loss with the first
// foundation), and 2.3's Hideout (fxrxnpdkpjpj: lost with nothing said until the noose).
import { describe, expect, it } from 'vitest';
import { checkPlacement, hasStatus } from '@threat-command/sim';
import { gameOverOf } from './missionHost';
import type { Run } from './missionHost';
import { startMissionDebug } from './missionDebug';
import { finalOver, objectiveStates, owned } from './missionDriver';
import { packHideout } from './burnedOutDriver';
import type { SimEvent } from '@threat-command/sim';
import type { MissionDifficulty } from '../../../../packages/packs/src/mission';

const SECOND = 30;
const DIFFICULTIES: MissionDifficulty[] = ['easy', 'normal', 'hard'];
const SUBSTATION = { x: 1975, y: 770 };
/** The spot of the report: open snow up-left of the Reactor, where the ghost is green. */
const REPORTED = { x: 1858, y: 887 };

const steps = (run: Run, n: number): void => { for (let t = 0; t < n && finalOver(run) === undefined; t++) run.host.stepOnce(); };
const find = (run: Run, template: string) => owned(run, 1).find((o) => o.template.id === `u2050.${template}`);
const kill = (run: Run, ids: number[]): void => { run.world.enqueue({ type: 'debug.kill', player: 1, objects: ids }); };
const lines = (events: SimEvent[]): string[] => events.flatMap((e) => (e.type === 'missionSay' ? [e.line] : []));
const buildCore = (run: Run, at: { x: number; y: number }): void => {
  run.host.handle({ t: 'command', command: { type: 'build', player: 1, objects: [find(run, 'Assembler')!.id], template: 'u2050.Core', pos: at, yaw: 0 } });
};

describe('4.1 Boot: the first Core', () => {
  it('on the reported spot it stands and is finished, on every difficulty', async () => {
    for (const difficulty of DIFFICULTIES) {
      const run = await startMissionDebug('boot', { difficulty });
      steps(run, 2);
      expect(checkPlacement(run.world, 1, find(run, 'Assembler')!.id, 'u2050.Core', REPORTED, 0)).toBe('ok');
      buildCore(run, REPORTED);
      steps(run, 75 * SECOND);
      expect(finalOver(run), difficulty).toBeUndefined();
      const core = find(run, 'Core');
      expect(core, difficulty).toBeDefined();
      expect(hasStatus(core!.status, 'underConstruction'), difficulty).toBe(false);
    }
  }, 900_000);

  it('no neutral gun reaches any green spot near the start', async () => {
    const run = await startMissionDebug('boot', { difficulty: 'easy' });
    steps(run, 2);
    const builder = find(run, 'Assembler')!.id;
    const guns = run.world.objects().filter((o) => o.owner === 0 && o.template.kinds.includes('canAttack'));
    let green = 0;
    const covered: string[] = [];
    for (let x = SUBSTATION.x - 500; x <= SUBSTATION.x + 500; x += 40) {
      for (let y = SUBSTATION.y - 500; y <= SUBSTATION.y + 500; y += 40) {
        if (checkPlacement(run.world, 1, builder, 'u2050.Core', { x, y }, 0) !== 'ok') continue;
        green++;
        // 180 is the Drone Tower's range; 45 covers the Core's own footprint
        if (guns.some((g) => Math.hypot(g.pos.x - x, g.pos.y - y) < 225)) covered.push(`${x},${y}`);
      }
    }
    expect(green).toBeGreaterThan(100);
    expect(covered).toEqual([]);
  }, 900_000);

  it('a first foundation destroyed or cancelled does not end the mission', async () => {
    const run = await startMissionDebug('boot', { difficulty: 'easy' });
    steps(run, 2);
    buildCore(run, REPORTED);
    steps(run, 5 * SECOND);
    kill(run, [find(run, 'Core')!.id]);
    steps(run, 10 * SECOND);
    expect(find(run, 'Core')).toBeUndefined();
    expect(finalOver(run)).toBeUndefined();
    expect(find(run, 'Assembler')).toBeDefined();
  }, 900_000);

  it('the Assembler lost before a Core stands: the mission ends at once, saying so and not the grid', async () => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug('boot', { difficulty: 'easy' }, events);
    steps(run, 2 * SECOND);
    kill(run, [find(run, 'Assembler')!.id]);
    steps(run, 3 * SECOND);
    expect(gameOverOf(run.messages)).toMatchObject({ over: true, winners: [2] });
    expect(lines(events)).toContain('noBuilder');
    expect(lines(events)).not.toContain('fault');
  }, 900_000);

  it('a standing base that is destroyed still loses, on the defeat line', async () => {
    const events: SimEvent[] = [];
    const run = await startMissionDebug('boot', { difficulty: 'easy' }, events);
    steps(run, 2);
    buildCore(run, REPORTED);
    steps(run, 75 * SECOND);
    kill(run, [find(run, 'Core')!.id]);
    steps(run, 3 * SECOND);
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lines(events)).toContain('lost');
  }, 900_000);
});

describe('2.3 Burned Out: the Hideout', () => {
  const start = async (events: SimEvent[]): Promise<Run> => { const run = await startMissionDebug('burned-out', { difficulty: 'easy' }, events); steps(run, 3 * SECOND); return run; };

  it('destroyed: the mission ends at once with the reason', async () => {
    const events: SimEvent[] = [];
    const run = await start(events);
    kill(run, [find(run, 'Hideout')!.id]);
    steps(run, 3 * SECOND);
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(objectiveStates(run)['settle']).toBe('failed');
    expect(lines(events)).toContain('noHideout');
  }, 900_000);

  it('packed into a Caravan it is not lost, and the Caravan destroyed is', async () => {
    const events: SimEvent[] = [];
    const run = await start(events);
    expect(packHideout(run)).toBe(true);
    steps(run, 15 * SECOND);
    expect(find(run, 'Caravan')).toBeDefined();
    expect(finalOver(run)).toBeUndefined();
    kill(run, [find(run, 'Caravan')!.id]);
    steps(run, 3 * SECOND);
    expect(run.world.mission?.()?.ended).toBe('lose');
    expect(lines(events)).toContain('noHideout');
  }, 900_000);
});

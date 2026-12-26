// A 2050 deploy-style unit (`holdGuardPost`) that guards and is idle digs in and stays dug in (Kiln's Crucibles hold a choke this way); a Zero Hour one keeps EA's DeployStyleAIUpdate.
import { describe, expect, it } from 'vitest';
import { deployStateOf } from '../../src/ai/deployStyle';
import { hasStatus } from '../../src/core/status';
import { cWorld } from '../fixtures/m6bCWorld';
import { m6bCRuleset } from '../fixtures/m6bCEngine';

const READY_TO_ATTACK = 2;

/** The fixture's deployer, and a copy with the 2050 `holdGuardPost` (kept out of the shared fixture: the m6bC scenarios' hashes cover its templates). */
function deployWorld() {
  const rs = m6bCRuleset();
  const objects = rs.objects as { id: string; components: { type: string; config?: Record<string, unknown> }[] }[];
  const dep = objects.find((o) => o.id === 'fxc.Deployer')!;
  const holder = { ...dep, id: 'fxc.PostHolder', components: dep.components.map((c) => (c.type === 'ai.deployStyle' ? { ...c, config: { ...c.config, holdGuardPost: true } } : c)) };
  return cWorld({ ruleset: { ...rs, objects: [...objects, holder] } as typeof rs });
}

function guardFor600(template: string): number[] {
  const w = deployWorld();
  const u = w.spawn(template, 1, 400, 400);
  w.world.enqueue({ type: 'guardPosition', player: 1, objects: [u.id], at: { x: 400, y: 400 } });
  w.step(100);
  const states: number[] = [deployStateOf(u)];
  for (let i = 0; i < 600; i++) { w.step(1); states.push(deployStateOf(u)); }
  if (template === 'fxc.PostHolder') expect(hasStatus(u.status, 'deployed')).toBe(true);
  return states;
}

describe('ai.deployStyle guard', () => {
  it('2050 (holdGuardPost): a deployer on an idle guard stays dug in for 600 ticks', () => {
    expect(guardFor600('fxc.PostHolder').filter((s) => s !== READY_TO_ATTACK)).toEqual([]);
  });

  it("Zero Hour (no holdGuardPost): EA's re-walk to the post still packs the deployer", () => {
    expect(guardFor600('fxc.Deployer').some((s) => s !== READY_TO_ATTACK)).toBe(true);
  });
});

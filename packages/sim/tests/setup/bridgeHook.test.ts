// The template that stands for a map-placed bridge is named by the ruleset (`gameData.hooks.bridgeTemplate`), not by a Zero Hour id; without a hook the first non-landmark bridge object
// is used, as before (docs/plans/two-paths.md B7). Synthetic only.
import { describe, expect, it } from 'vitest';
import type { MapBridge, RulesetInput } from '../../src';
import { compileContent, createSim, realParts } from '../../src';
import { spawnMapBridges } from '../../src/setup/mapObjects';
import { heightField } from '../../src/map/synthetic';
import { BRIDGE_TEMPLATES } from '../fixtures/bridge';
import { bridgeRuleset } from '../fixtures/bridgeEngine';

const bridge: MapBridge = { template: 'fx.Bridge', from: { x: 160, y: 150 }, to: { x: 440, y: 150 }, scale: 1, minY: -30, maxY: 30, name: 'deck' };
const gully = () => heightField(61, 31, (i) => (i <= 18 || i >= 42 ? 30 : 0), { id: 'synthetic.gully', bridges: [bridge], bridgeTemplates: { ...BRIDGE_TEMPLATES } });

/** The bridge ruleset plus a second ordinary bridge object, optionally with the hook naming one of them. */
function ruleset(hook: string | null): RulesetInput {
  const base = bridgeRuleset();
  const generic = (base.objects ?? []).find((o) => o.id === 'fx.BrGenericBridge')!;
  const second = { ...generic, id: 'fx.BrSecondBridge' };
  const first = { ...generic, id: 'fx.BrAaaBridge' };
  return { ...base, objects: [...(base.objects ?? []).filter((o) => o.id !== 'fx.BrGenericBridge'), first, second], ...(hook === null ? {} : { gameData: { ...(base.gameData ?? {}), hooks: { bridgeTemplate: hook } } }) };
}

function placedTemplate(hook: string | null): string {
  const content = compileContent(ruleset(hook));
  const map = gully();
  const parts = realParts(map, content);
  const world = createSim({
    seed: 7, content: parts.content ?? content, map, factories: parts.factories, services: parts.services,
    players: [{ index: 1, faction: 'fx.FactionUsa', color: 1, money: 0 }, { index: 2, faction: 'fx.FactionChina', color: 2, money: 0 }],
  });
  const ids = spawnMapBridges(world, map);
  expect(ids).toHaveLength(1);
  return world.get(ids[0]!)!.template.id;
}

describe('the template of a map-placed bridge', () => {
  it('is the one gameData.hooks.bridgeTemplate names', () => {
    expect(placedTemplate('fx.BrSecondBridge')).toBe('fx.BrSecondBridge');
    expect(placedTemplate('fx.BrAaaBridge')).toBe('fx.BrAaaBridge');
  });

  it('is the first ordinary bridge object when the ruleset names none; a hook naming nothing the ruleset has does the same', () => {
    const first = placedTemplate(null);
    expect(['fx.BrAaaBridge', 'fx.BrSecondBridge']).toContain(first);
    expect(placedTemplate('fx.NoSuchBridge')).toBe(first);
  });
});

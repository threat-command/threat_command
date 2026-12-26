// Owner: WP-D. Templates the AI tests need beyond `fixture:m6b`, applied by those tests alone (`m6bWorld({ ruleset })`), NOT by `m6bRuleset()`: adding a template to the shared fixture moves
// the world hash of every m6b scenario.
//   fx.D.Depot (cost 1000) and fx.D.Hut (cost 300): plain structures the superweapon search has a value for (the base fixture's templates are free, so every spot ties);
//   fx.D.Tank (cost 400): a vehicle, the "military" a sneak attack avoids.
import type { RulesetInput } from '../../src';

export const withAiTemplates = (ruleset: RulesetInput): RulesetInput => {
  const objects = ruleset.objects ?? [];
  const bunker = objects.find((o) => o.id === 'fx.Bunker');
  const rifleman = objects.find((o) => o.id === 'fx.Rifleman');
  if (bunker === undefined || rifleman === undefined) return { ...ruleset };
  const plain = (id: string, money: number) => ({
    ...bunker, id, cost: { money, buildTimeSec: 1, refund: 0 }, kinds: bunker.kinds.filter((k) => k !== 'garrisonable'),
    components: bunker.components.filter((c) => c.type.startsWith('body') || c.type.startsWith('die') || c.type.startsWith('death')),
  });
  return {
    ...ruleset,
    objects: [
      ...objects,
      plain('fx.D.Depot', 1000), plain('fx.D.Hut', 300),
      { ...rifleman, id: 'fx.D.Tank', cost: { money: 400, buildTimeSec: 1, refund: 0 }, kinds: [...rifleman.kinds.filter((k) => k !== 'infantry'), 'vehicle'] },
    ],
  };
};

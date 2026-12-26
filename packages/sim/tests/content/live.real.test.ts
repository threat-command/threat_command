// Live content on the stock ruleset (Milestone 7 WP-A, AC2): the gate overlay applied to a running Zero Hour world, reverted to the original hashes, and the time it takes.
// Reads the converted pack (GEN_PACKS, default /private/tmp/gen-packs-m6b-int); skipped when absent, a failure under GEN_REAL_REQUIRED=1.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { RulesetInput, SimEvent, World } from '../../src';
import { realPacks } from '../../../../tests/realData';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
const real = realPacks({ label: 'live content on the stock ruleset', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const have = real.have;
const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi'];

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('live content on the stock ruleset', () => {
  it('the pack is there (fails under GEN_REAL_REQUIRED=1 when it is not)', () => {
    expect(have).toBe(true);
  });
  if (!have) return;

  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of KINDS) {
    const f = join(PACKS, 'zh-rules/rules', `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  const input: RulesetInput = rulesetFromFiles(files);
  const gate = JSON.parse(readFileSync(join(repo, 'content/overlays/m7-gate.json'), 'utf8')) as OverlayV1;

  function world(): World {
    const map = flat(120, 120);
    const content = compileContent(input);
    const parts = realParts(map, content);
    const w = createSim({
      seed: 5, content: parts.content ?? content, map, debugCommands: true, factories: parts.factories, services: parts.services,
      players: [{ index: 1, faction: 'zh.FactionAmerica', color: 1, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'zh.FactionChina', color: 2, relations: [{ with: 1, relation: 'enemies' }] }],
      live: { ruleset: input, prepare: parts.prepare as NonNullable<typeof parts.prepare> },
    });
    parts.bind?.(w);
    return w;
  }
  const rejected = (events: readonly SimEvent[]): unknown[] => events.filter((e) => e.type === 'commandRejected');

  it('the gate overlay applies live: Crusader 675, Tomahawk range 402.5, every other definition untouched; apply [] gives the original hashes back', () => {
    const a = world();
    const b = world();
    for (const w of [a, b]) {
      w.create('zh.AmericaTankCrusader', 1, { x: 400, y: 400, z: 0 }, 0);
      w.create('zh.AmericaVehicleTomahawk', 1, { x: 400, y: 440, z: 0 }, 0);
    }
    const crusader = a.content.template('zh.AmericaTankCrusader');
    const gun = a.content.weapons?.get('zh.TomahawkMissileWeapon');
    expect([crusader?.cost.money, gun?.range]).toEqual([900, 350]);
    for (let i = 0; i < 5; i++) { a.step(); b.step(); }

    a.enqueue({ type: 'overlay.apply', player: 1, stack: [gate] });
    const t0 = performance.now();
    const events = a.step().events;
    const ms = performance.now() - t0;
    b.step();
    expect(rejected(events)).toEqual([]);
    expect(events.filter((e) => e.type === 'overlayApplied')).toEqual([expect.objectContaining({ changed: 2, live: 2, newObjects: 0 })]);
    expect([crusader?.cost.money, gun?.range]).toEqual([675, 402.5]);
    expect(a.content.weapons?.get('zh.CrusaderTankGun')?.primaryDamage).toBe(60);
    expect(a.hash()).not.toBe(b.hash());
    console.log(`live apply of m7-gate on the stock ruleset (first apply, includes building the stock docs): ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500); // AC2.5 [target]

    a.enqueue({ type: 'overlay.apply', player: 1, stack: [] });
    const t1 = performance.now();
    a.step();
    const revert = performance.now() - t1;
    b.step();
    console.log(`live revert on the stock ruleset: ${revert.toFixed(1)} ms`);
    expect([crusader?.cost.money, gun?.range]).toEqual([900, 350]);
    expect(a.hash()).toBe(b.hash());
    for (let i = 0; i < 10; i++) { a.step(); b.step(); expect(a.hash()).toBe(b.hash()); }
    expect(a.contentState()).toMatchObject({ liveDiffHash: null, applies: 2 });
  });

  it('a stock mid-fight edit: the Crusader\'s gun cloned for it alone, the GLA Light Tank that shares the gun is untouched', () => {
    const w = world();
    const crusader = w.create('zh.AmericaTankCrusader', 1, { x: 400, y: 400, z: 0 }, 0);
    const light = w.create('zh.GLALightTank', 2, { x: 400, y: 450, z: 0 }, 0);
    const only: OverlayV1 = {
      schema: 'gen.overlay/1', id: 'only', label: 'only', targets: { pack: 'zh-rules', schema: '^3' },
      patches: [
        { op: 'clone', kind: 'weapons', entry: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader', from: 'zh.CrusaderTankGun' },
        { op: 'set', kind: 'weapons', entry: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader', path: 'damage.primary', value: 90 },
        { op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader' },
      ],
    };
    w.enqueue({ type: 'overlay.apply', player: 1, stack: [only] });
    expect(rejected(w.step().events)).toEqual([]);
    const damage = (o: ReturnType<World['create']>): number | undefined => (o.slots.weapons as unknown as { def(s: string): { primaryDamage: number } | null }).def('primary')?.primaryDamage;
    expect(damage(crusader)).toBe(90);
    expect(damage(light)).toBe(60);
  });
});

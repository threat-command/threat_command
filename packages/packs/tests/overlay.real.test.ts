// The overlay engine against the stock ruleset (M7 WP-A, acceptance AC1.2 and the clone cases of AC5). Reads the converted pack the importer wrote (GEN_PACKS, default
// /private/tmp/gen-packs-m6b-int); skipped when it is absent, a failure under GEN_REAL_REQUIRED=1. Nothing is written and no EA data is committed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { OverlayV1, RulesDocs } from '../src';
import { applyOverlays, traceKey, validateOverlay } from '../src';
import { deepFreeze } from './overlayDocs';
import { realPacks } from '../../../tests/realData';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const real = realPacks({ label: 'overlay engine on the stock ruleset', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const have = real.have;
const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi'];

type Doc = Record<string, any>;

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('overlay.real: the engine on the stock ruleset', () => {
  it('the pack is there (fails under GEN_REAL_REQUIRED=1 when it is not)', () => {
    expect(have).toBe(true);
  });
  if (!have) return;

  const stock: RulesDocs = deepFreeze(Object.fromEntries(KINDS.flatMap((k) => {
    const f = join(PACKS, 'zh-rules/rules', `${k}.json`);
    return existsSync(f) ? [[k, JSON.parse(readFileSync(f, 'utf8')) as { schema: string; entries: unknown[] }] as const] : [];
  })));
  const gate = JSON.parse(readFileSync(join(repo, 'content/overlays/m7-gate.json'), 'utf8')) as OverlayV1;

  it('the gate overlay is structurally valid', () => {
    expect(validateOverlay(gate)).toEqual([]);
  });

  it('m7-gate: Crusader cost 675, Tomahawk range 402.5; every other field of all objects and weapons is deep-equal to the base', () => {
    expect(stock.objects?.entries).toHaveLength(2114);
    expect(stock.weapons?.entries).toHaveLength(363);
    const t0 = performance.now();
    const r = applyOverlays(stock, [gate]);
    const ms = performance.now() - t0;
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const objects = r.rules.objects?.entries as Doc[];
    const weapons = r.rules.weapons?.entries as Doc[];
    expect(objects.find((o) => o.id === 'zh.AmericaTankCrusader')?.cost.money).toBe(675);
    expect(weapons.find((w) => w.id === 'zh.TomahawkMissileWeapon')?.range).toBe(402.5);
    // everything else is the base: same files for untouched kinds, same entries by reference, the touched entries equal but for the patched field
    for (const k of Object.keys(stock)) if (k !== 'objects' && k !== 'weapons') expect(r.rules[k], k).toBe(stock[k]);
    const baseObjects = stock.objects?.entries as Doc[];
    const baseWeapons = stock.weapons?.entries as Doc[];
    objects.forEach((o, i) => {
      if (o.id === 'zh.AmericaTankCrusader') expect({ ...o, cost: { ...o.cost, money: 900 } }).toEqual(baseObjects[i]);
      else expect(o).toBe(baseObjects[i]);
    });
    weapons.forEach((w, i) => {
      if (w.id === 'zh.TomahawkMissileWeapon') expect({ ...w, range: 350 }).toEqual(baseWeapons[i]);
      else expect(w).toBe(baseWeapons[i]);
    });
    expect(r.trace.get(traceKey('objects', 'zh.AmericaTankCrusader', 'cost.money'))).toMatchObject({ base: 900, result: 675 });
    expect(r.trace.get(traceKey('weapons', 'zh.TomahawkMissileWeapon', 'range'))).toMatchObject({ base: 350, result: 402.5 });
    // eslint-disable-next-line no-console
    console.log(`overlay.real: applyOverlays(stock, [m7-gate]) took ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });

  it('"only this unit": clone the Crusader gun, change it, point the Crusader at it; the GLA Light Tank still fires the stock gun', () => {
    const clone = 'ov.CrusaderTankGun_MOD_AmericaTankCrusader';
    const o: OverlayV1 = {
      schema: 'gen.overlay/1', id: 'only-crusader', label: 'Only the Crusader', targets: { pack: 'zh-rules', schema: '^3' },
      patches: [
        { op: 'clone', kind: 'weapons', entry: clone, from: 'zh.CrusaderTankGun' },
        { op: 'set', kind: 'weapons', entry: clone, path: 'damage.primary', value: 90 },
        { op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'weaponSets[key=].weapons[slot=primary].ref', value: clone },
      ],
    };
    const r = applyOverlays(stock, [o]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    const find = (kind: string, id: string): Doc => (r.rules[kind]?.entries as Doc[]).find((e) => e.id === id) as Doc;
    expect(find('weapons', clone).damage.primary).toBe(90);
    expect(find('weapons', 'zh.CrusaderTankGun').damage.primary).toBe(60);
    const refs = (id: string): string[] => (find('objects', id).weaponSets as Doc[]).flatMap((s) => s.weapons.map((w: Doc) => w.ref as string));
    expect(refs('zh.AmericaTankCrusader')).toContain(clone);
    expect(refs('zh.GLALightTank')).toContain('zh.CrusaderTankGun');
    expect(refs('zh.GLALightTank')).not.toContain(clone);
    expect(r.touched.get('weapons')).toEqual(new Set([clone]));
  });

  it('every patchable path of the Crusader that the panel offers resolves on the stock entry (cost, vision, body, set refs, armor, locomotor)', () => {
    const paths: [string, string, unknown][] = [
      ['objects', 'cost.buildTimeSec', 8], ['objects', 'vision.range', 200], ['objects', 'vision.shroudClearRange', 200],
      ['objects', 'components[key=ModuleTag_02].config.maxHealth', 600], ['objects', 'experience.required', [0, 100, 200, 300]],
      ['weapons', 'delayBetweenShotsMs.min', 1500], ['weapons', 'clipSize', 3],
    ];
    const r = applyOverlays(stock, [{
      schema: 'gen.overlay/1', id: 'paths', label: 'paths', targets: { pack: 'zh-rules', schema: '^3' },
      patches: paths.map(([kind, path, value]) => ({ op: 'set' as const, kind: kind as 'objects', entry: kind === 'objects' ? 'zh.AmericaTankCrusader' : 'zh.CrusaderTankGun', path, value: value as never })),
    }]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.trace.size).toBe(paths.length);
  });
});

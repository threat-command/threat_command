// Hand-typed spot values (spotValues.ts) against the ruleset built from the stock install AND the independent
// oracle. Local only; reads the install read only.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fsDirectory } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { buildRuleset } from '../../src/rules/buildRuleset';
import type { RulesetBuild } from '../../src/rules/contracts';
import { moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { readOracle } from './oracle/iniOracle';
import type { Oracle } from './oracle/iniOracle';
import { BODY_SPOTS, SPOTS } from './spotValues';

defineRealGuard();

const at = (root: unknown, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], root);

/** the same value, read from the oracle's own field names */
function oracleValue(o: Oracle, kind: string, name: string, path: string): unknown {
  switch (kind) {
    case 'objects': {
      const x = o.objects.get(name)!;
      return ({ 'cost.money': x.cost, 'cost.buildTimeSec': x.buildTime, 'vision.range': x.vision, 'vision.shroudClearRange': x.shroud } as Record<string, unknown>)[path];
    }
    case 'weapons': {
      const x = o.weapons.get(name)!;
      return ({
        'damage.primary': x.primary, 'damage.secondary': x.secondary, 'damage.secondaryRadius': x.secondaryRadius, range: x.range,
        projectileSpeed: x.projectileSpeed, 'delayBetweenShotsMs.min': x.delayMin, 'delayBetweenShotsMs.max': x.delayMax,
        clipSize: x.clipSize, clipReloadMs: x.clipReloadMs,
      } as Record<string, unknown>)[path];
    }
    case 'locomotors': {
      const x = o.locomotors.get(name)!;
      return ({
        speed: x.speed, speedDamaged: x.speedDamaged, acceleration: x.acceleration, accelerationDamaged: x.accelerationDamaged,
        turnRateDegPerSec: x.turnRate, turnRateDamagedDegPerSec: x.turnRateDamaged,
      } as Record<string, unknown>)[path];
    }
    case 'armors':
      return o.armors.get(name)![path.replace('damagePercent.', '')];
    case 'upgrades': {
      const x = o.upgrades.get(name)!;
      return ({ 'cost.money': x.cost, 'cost.buildTimeSec': x.buildTime } as Record<string, unknown>)[path];
    }
    default:
      return undefined;
  }
}

describeReal('real data: hand-typed spot values', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let build: RulesetBuild;
  let oracle: Oracle;

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const gd = await openGameData(zh, base, { profile: 'stock' });
    oracle = await readOracle(gd.vfs);
    build = buildRuleset(await loadRulesSource(gd.vfs, moduleRow), { text: null, modules: moduleRow, generator: { name: 'gen-importer', version: 'spot-test' } });
  }, 120_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  const entry = (kind: string, name: string): unknown => build.files.get(kind as never)!.entries.find((e) => e.id === `zh.${name}`);

  it('GEN-C-SPOT-1: at least 30 hand-typed values, across objects, weapons, locomotors, armours, upgrades, a science and a special power', () => {
    expect(SPOTS.length + BODY_SPOTS.length * 2).toBeGreaterThanOrEqual(30);
    expect(new Set(SPOTS.map((s) => s[0]))).toEqual(new Set(['objects', 'weapons', 'locomotors', 'armors', 'upgrades', 'sciences', 'specialPowers']));
  });

  it('GEN-C-SPOT-2: every spot value equals the ruleset', () => {
    const wrong: string[] = [];
    for (const [kind, name, path, expected] of SPOTS) {
      const e = entry(kind, name);
      if (!e) wrong.push(`${kind}/${name}: missing`);
      else if (at(e, path) !== expected) wrong.push(`${kind}/${name} ${path}: ruleset ${String(at(e, path))}, typed ${String(expected)}`);
    }
    expect(wrong).toEqual([]);
    for (const [name, max, initial] of BODY_SPOTS) {
      const body = (entry('objects', name) as { components: { type: string; config: Record<string, number> }[] }).components.filter((c) => c.type.startsWith('body.'));
      expect(body.map((b) => [b.config.maxHealth, b.config.initialHealth]), name).toEqual([[max, initial]]);
    }
  });

  it('GEN-C-SPOT-3: every spot value also equals the oracle, so the two readings and the typed numbers agree', () => {
    const wrong: string[] = [];
    let compared = 0;
    for (const [kind, name, path, expected] of SPOTS) {
      if (kind === 'sciences' || kind === 'specialPowers') continue;
      compared++;
      const v = oracleValue(oracle, kind, name, path);
      if (v !== expected) wrong.push(`${kind}/${name} ${path}: oracle ${String(v)}, typed ${String(expected)}`);
    }
    for (const [name, max, initial] of BODY_SPOTS) {
      compared += 2;
      const o = oracle.objects.get(name)!;
      if (o.maxHealth !== max || o.initialHealth !== initial) wrong.push(`${name}: oracle health ${o.maxHealth}/${o.initialHealth}, typed ${max}/${initial}`);
    }
    expect(wrong).toEqual([]);
    expect(compared).toBeGreaterThanOrEqual(60);
  });
});

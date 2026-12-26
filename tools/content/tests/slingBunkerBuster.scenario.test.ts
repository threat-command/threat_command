// The Sling's two shells (card C3: it paid 20 scrap a shot for less damage than a free Longbow): the ordinary shell is free and always fires; at a structure, with the price in hand, the shot is a
// bunker-buster that takes 40 scrap and does 270 (2.5 times 108). The scenario in packages/sim/scenarios/u2050/units/fray runs on the committed rules (it must pass, every recorded hash holding) and
// on copies in which the mechanism is broken in one way each (it must fail, and a NAMED check must be the one that does).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const FILE = join(REPO, 'packages/sim/scenarios/u2050/units/fray/sling-bunker-buster.json');
const PACKS = join(REPO, 'content/packs');

type Any = Record<string, any>;

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** A copy of the 2050 rules with `edit` applied to the parsed weapons document. */
function mutated(edit: (weapons: Any[]) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-sling-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const wfile = join(dir, 'u2050-rules/rules/weapons.json');
  const w = JSON.parse(readFileSync(wfile, 'utf8')) as { entries: Any[] };
  edit(w.entries);
  writeFileSync(wfile, JSON.stringify(w, null, 2));
  return dir;
}

const weapon = (weapons: Any[], id: string): Any => weapons.find((x) => x.id === `u2050.Weapon_${id}`)!;

describe('the Sling bunker-buster on the real 2050 rules', () => {
  it('the committed ordinary shell is free and unchanged, and the buster costs 40 scrap for 270 damage; no other weapon costs scrap', () => {
    const w = JSON.parse(readFileSync(join(PACKS, 'u2050-rules/rules/weapons.json'), 'utf8')) as { entries: Any[] };
    const ordinary = weapon(w.entries, 'SlingMissile');
    expect(ordinary.scrapPerShot).toBeUndefined();
    expect([ordinary.damage.primary, ordinary.damage.primaryRadius, ordinary.range, ordinary.minRange, ordinary.delayBetweenShotsMs.min]).toEqual([108, 45, 400, 120, 6500]);
    expect(ordinary.bunkerBuster).toBe('u2050.Weapon_SlingBunkerBuster');
    const buster = weapon(w.entries, 'SlingBunkerBuster');
    expect(buster.scrapPerShot).toBe(40);
    expect([buster.damage.primary, buster.range, buster.minRange, buster.delayBetweenShotsMs.min]).toEqual([270, 400, 120, 6500]);
    expect(w.entries.filter((x) => x.scrapPerShot !== undefined).map((x) => x.id)).toEqual(['u2050.Weapon_SlingBunkerBuster']);
    expect(w.entries.filter((x) => x.bunkerBuster !== undefined).map((x) => x.id)).toEqual(['u2050.Weapon_SlingMissile']);
  });

  it('sling-bunker-buster passes on the committed rules, every bound and every recorded hash', () => {
    const r = cli([FILE, '--packs', PACKS, '--replay']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('PASS  u2050.units.fray.sling-bunker-buster');
    expect(r.out).toContain('1 passed, 0 failed, 0 skipped');
    expect(r.out).toMatch(/recorded hashes match \(every 30 ticks\)/);
    expect(r.out).toContain('ok   event: 2 weaponFired events where {"source":"sa","weapon":"u2050.Weapon_SlingBunkerBuster"}');
    expect(r.out).toContain('ok   event: 0 weaponFired events where {"source":"sb","weapon":"u2050.Weapon_SlingBunkerBuster"}');
  }, 240_000);

  it('fails when the ordinary shell costs scrap again (the old rule): the Sling fires nothing at tick 30', () => {
    const r = cli([FILE, '--packs', mutated((weapons) => { weapon(weapons, 'SlingMissile').scrapPerShot = 20; })]);
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  u2050.units.fray.sling-bunker-buster');
    expect(r.out).toMatch(/FAIL event: \d+ weaponFired events where \{"source":"sb","weapon":"u2050.Weapon_SlingMissile"\}, expected 4/);
  }, 120_000);

  it('fails when the Sling has no bunker-buster: the structure takes only ordinary shells and no scrap goes', () => {
    const r = cli([FILE, '--packs', mutated((weapons) => { delete weapon(weapons, 'SlingMissile').bunkerBuster; })]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 0 weaponFired events where \{"source":"sa","weapon":"u2050.Weapon_SlingBunkerBuster"\}, expected 2/);
    expect(r.out).toMatch(/FAIL player: f scrap 100 at tick 700, expected 20/);
  }, 120_000);

  it('fails when the buster costs 60: only one buster is paid for, on the shot count', () => {
    const r = cli([FILE, '--packs', mutated((weapons) => { weapon(weapons, 'SlingBunkerBuster').scrapPerShot = 60; })]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL event: 1 weaponFired events where \{"source":"sa","weapon":"u2050.Weapon_SlingBunkerBuster"\}, expected 2/);
  }, 120_000);

  it('a checkpoint taken while a buster flies (tick 240) and one between shots restores to the same hashes and runs on identically', () => {
    const r = cli([FILE, '--packs', PACKS, '--checkpoint-at', '240,500', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 1 of 1 scenarios pass, 0 fail');
  }, 240_000);
});

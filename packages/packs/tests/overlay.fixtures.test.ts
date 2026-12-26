// The committed overlay fixtures (M7 phase 0): the gate overlay in content/overlays/ and the synthetic ones under packages/sim/tests/fixtures/overlays/.
// Checked against the spec without the applier (WP-A's): file form, vocabulary, paths through the real grammar. With the stock pack (GEN_PACKS, default
// ~/Library/Caches/generals-engine/zh-packs-stock, the persistent Zero Hour import; skipped when absent, a failure under GEN_REAL_REQUIRED=1) the gate overlay's targets and the plan's verified facts are
// read from the real ruleset files.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { OVERLAY_CLONE_KINDS, OVERLAY_CLONE_PREFIX, OVERLAY_ID_PATTERN, OVERLAY_KINDS, OVERLAY_OPS, OVERLAY_SCHEMA, parsePath, stableJson, targetsMatch } from '../src';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const files = [
  join(repo, 'content/overlays/m7-gate.json'),
  ...readdirSync(join(repo, 'packages/sim/tests/fixtures/overlays')).filter((f) => f.endsWith('.json')).sort().map((f) => join(repo, 'packages/sim/tests/fixtures/overlays', f)),
];

describe('overlay fixtures', () => {
  it('finds the gate overlay and the four synthetic ones', () => {
    expect(files.map((f) => basename(f))).toEqual(['m7-gate.json', 'm7-clone-fx.json', 'm7-cost-fx.json', 'm7-damage-x2-fx.json', 'm7-range-fx.json']);
  });

  describe.each(files.map((f) => [basename(f), f] as const))('%s', (name, file) => {
    const text = readFileSync(file, 'utf8');
    const doc = JSON.parse(text) as Record<string, any>;

    it('is in stableJson form, named after its id, with the keys of the spec only', () => {
      expect(text).toBe(stableJson(doc));
      expect(name).toBe(`${doc.id}.json`);
      expect(OVERLAY_ID_PATTERN.test(doc.id)).toBe(true);
      expect(doc.schema).toBe(OVERLAY_SCHEMA);
      expect(Object.keys(doc).every((k) => ['schema', 'id', 'label', 'description', 'targets', 'madeAgainst', 'source', 'patches'].includes(k))).toBe(true);
      expect(typeof doc.label).toBe('string');
      expect(doc.label.length).toBeGreaterThan(0);
      expect(targetsMatch(doc.targets.schema, 3)).toBe(true);
      expect(['zh-rules', 'fixture:mini', 'fixture:base']).toContain(doc.targets.pack);
      expect(doc.source).toMatchObject({ tool: 'hand', ref: null });
    });

    it('every patch uses the vocabulary and a path the grammar parses', () => {
      expect(doc.patches.length).toBeGreaterThan(0);
      for (const [i, p] of (doc.patches as Record<string, any>[]).entries()) {
        expect(OVERLAY_OPS, `patch ${i}`).toContain(p.op);
        expect(OVERLAY_KINDS, `patch ${i}`).toContain(p.kind);
        if (p.op === 'clone') {
          expect(Object.keys(p).sort()).toEqual(['entry', 'from', 'kind', 'op']);
          expect(OVERLAY_CLONE_KINDS).toContain(p.kind);
          expect(p.entry.startsWith(OVERLAY_CLONE_PREFIX)).toBe(true);
        } else {
          expect(Object.keys(p).sort()).toEqual(['entry', 'kind', 'op', 'path', 'value']);
          expect(Array.isArray(parsePath(p.path)), `patch ${i} path ${p.path}`).toBe(true);
          if (p.op !== 'set') expect(typeof p.value).toBe('number');
        }
      }
    });
  });

  it('m7-clone-fx.json: clone, patch the clone, then point the unit at it, in that order', () => {
    const doc = JSON.parse(readFileSync(join(repo, 'packages/sim/tests/fixtures/overlays/m7-clone-fx.json'), 'utf8')) as { patches: { op: string; entry: string }[] };
    expect(doc.patches.map((p) => `${p.op} ${p.entry}`)).toEqual([
      'clone ov.CrusaderGun_MOD_Crusader', 'set ov.CrusaderGun_MOD_Crusader', 'set fx.Crusader',
    ]);
  });
});

// Reads EA data, so it cannot be committed: where the import is absent the block below skips (set GEN_REAL_REQUIRED=1 to make that a failure).
const PACKS = process.env.GEN_PACKS ?? join(homedir(), 'Library/Caches/generals-engine/zh-packs-stock');
const have = existsSync(join(PACKS, 'zh-rules/rules/objects.json'));

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')(`the gate overlay against the stock ruleset (skipped when ${PACKS} has no zh-rules; GEN_PACKS points elsewhere)`, () => {
  // Read lazily: a skipped describe still runs its body, and the pack may be absent.
  const read = (kind: string): { entries: Record<string, any>[] } => (have ? JSON.parse(readFileSync(join(PACKS, 'zh-rules/rules', `${kind}.json`), 'utf8')) : { entries: [] }) as { entries: Record<string, any>[] };
  const objects = read('objects').entries;
  const weapons = read('weapons').entries;
  const gate = JSON.parse(readFileSync(join(repo, 'content/overlays/m7-gate.json'), 'utf8')) as { patches: { kind: string; entry: string; path: string; op: string; value: number }[] };

  it('the pack is there (fails under GEN_REAL_REQUIRED=1 when it is not)', () => {
    expect(have).toBe(true);
  });

  it('names a Crusader that costs 900 and a Tomahawk with range 350 (plan F11)', () => {
    expect(gate.patches.map((p) => `${p.op} ${p.kind} ${p.entry} ${p.path} ${p.value}`)).toEqual([
      'set objects zh.AmericaTankCrusader cost.money 675', 'mul weapons zh.TomahawkMissileWeapon range 1.15',
    ]);
    expect(objects.find((o) => o.id === 'zh.AmericaTankCrusader')?.cost).toMatchObject({ money: 900, buildTimeSec: 10 });
    expect(weapons.find((w) => w.id === 'zh.TomahawkMissileWeapon')?.range).toBe(350);
    expect(350 * 1.15).toBeCloseTo(402.5, 9);
  });

  it('the Crusader gun is 60 damage, range 150, 2000 ms, and shared by 7 objects (plan F11, F12)', () => {
    const gun = weapons.find((w) => w.id === 'zh.CrusaderTankGun');
    expect([gun?.damage.primary, gun?.range, gun?.delayBetweenShotsMs.min]).toEqual([60, 150, 2000]);
    const users = objects.filter((o) => (o.weaponSets as { weapons: { ref: string }[] }[]).some((s) => s.weapons.some((w) => w.ref === 'zh.CrusaderTankGun')));
    expect(users).toHaveLength(7);
    expect(users.map((u) => u.id)).toContain('zh.GLALightTank');
  });

  it('the weapons are widely shared: 141 of the 218 weapons named in weapon sets have more than one user object (plan F12)', () => {
    const users = new Map<string, Set<string>>();
    for (const o of objects) for (const s of o.weaponSets as { weapons: { ref: string }[] }[]) for (const w of s.weapons) (users.get(w.ref) ?? users.set(w.ref, new Set()).get(w.ref))!.add(o.id);
    expect(users.size).toBe(218);
    expect([...users.values()].filter((u) => u.size > 1)).toHaveLength(141);
  });

  it('the Crusader body module is ModuleTag_02 with maxHealth 480 (plan F11)', () => {
    const body = (objects.find((o) => o.id === 'zh.AmericaTankCrusader')?.components as { key: string; type: string; config: { maxHealth: number } }[]).find((c) => c.key === 'ModuleTag_02');
    expect([body?.type, body?.config.maxHealth]).toEqual(['body.active', 480]);
  });
});

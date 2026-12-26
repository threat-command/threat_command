// `validateOverlay` (M7 WP-A): the structural level of docs/formats/overlay.md. Every row of the "Structural level" table is a document that is otherwise valid
// except for the one change named, and the expected issue's fields are compared literally.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderOverlaySchema, validateOverlay } from '../src';

type Doc = Record<string, any>;
const repo = fileURLToPath(new URL('../../../', import.meta.url));

const valid = (): Doc => ({
  schema: 'gen.overlay/1', id: 'ov-test', label: 'Test', description: 'd',
  targets: { pack: 'zh-rules', schema: '^3' },
  madeAgainst: { contentHash: '1a2b3c4d' },
  source: { tool: 'game-panel', ref: null, exportedAt: '2026-10-19T21:00:00Z' },
  patches: [
    { op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'cost.money', value: 675 },
    { op: 'mul', kind: 'weapons', entry: 'zh.TomahawkMissileWeapon', path: 'range', value: 1.15 },
    { op: 'clone', kind: 'weapons', entry: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader', from: 'zh.CrusaderTankGun' },
    { op: 'set', kind: 'weapons', entry: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader', path: 'damage.primary', value: 90 },
    { op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'ov.CrusaderTankGun_MOD_AmericaTankCrusader' },
  ],
});
const withPatch = (p: Doc): Doc => ({ ...valid(), patches: [p] });
const field = (extra: Doc = {}): Doc => ({ op: 'set', kind: 'objects', entry: 'zh.A', path: 'cost.money', value: 1, ...extra });

describe('overlay.validate', () => {
  it('accepts the document of the spec, the empty overlay and every committed fixture', () => {
    expect(validateOverlay(valid())).toEqual([]);
    expect(validateOverlay({ schema: 'gen.overlay/1', id: 'empty', label: 'Empty', targets: { pack: 'zh-rules', schema: '^3' }, patches: [] })).toEqual([]);
    const files = [join(repo, 'content/overlays/m7-gate.json')];
    const dir = join(repo, 'packages/sim/tests/fixtures/overlays');
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) files.push(join(dir, f));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const f of files) expect(validateOverlay(JSON.parse(readFileSync(f, 'utf8'))), f).toEqual([]);
  });

  const rows: [string, unknown, Doc[]][] = [
    ['the document is [] (not an object)', [], [{ severity: 'error', code: 'bad-document', overlay: '', patch: null }]],
    ['schema gen.overlay/2', { ...valid(), schema: 'gen.overlay/2' }, [{ code: 'bad-document', overlay: 'ov-test', patch: null, at: 'schema' }]],
    ['id "My Overlay"', { ...valid(), id: 'My Overlay' }, [{ code: 'bad-id', overlay: 'My Overlay', patch: null, at: 'id' }]],
    ['label missing', (() => { const d = valid(); delete d.label; return d; })(), [{ code: 'bad-document', patch: null, at: 'label' }]],
    ['label ""', { ...valid(), label: '' }, [{ code: 'bad-document', patch: null, at: 'label' }]],
    ['extra top-level key', { ...valid(), color: 1 }, [{ code: 'unknown-key', patch: null, at: 'color' }]],
    ['targets missing', (() => { const d = valid(); delete d.targets; return d; })(), [{ code: 'bad-document', patch: null, at: 'targets' }]],
    ['targets.schema ~3', { ...valid(), targets: { pack: 'zh-rules', schema: '~3' } }, [{ code: 'bad-document', overlay: 'ov-test', patch: null, at: 'targets.schema' }]],
    ['patches {}', { ...valid(), patches: {} }, [{ code: 'bad-document', patch: null, at: 'patches' }]],
    ['patches[0] is 7', { ...valid(), patches: [7] }, [{ code: 'bad-document', patch: 0, at: 'patches[0]' }]],
    ['op remove', withPatch(field({ op: 'remove' })), [{ code: 'bad-op', patch: 0, at: 'patches[0].op', path: 'cost.money' }]],
    ['kind unit', withPatch(field({ kind: 'unit' })), [{ code: 'bad-kind', patch: 0, at: 'patches[0].kind', entry: 'zh.A', path: 'cost.money' }]],
    ['a patch key outside its op (note)', withPatch(field({ note: 1 })), [{ code: 'unknown-key', patch: 0, at: 'patches[0].note', kind: 'objects', entry: 'zh.A', path: 'cost.money' }]],
    ['from on a set', withPatch(field({ from: 'x' })), [{ code: 'unknown-key', patch: 0, at: 'patches[0].from' }]],
    ['entry missing', withPatch((() => { const p = field(); delete p.entry; return p; })()), [{ code: 'bad-value', patch: 0, at: 'patches[0].entry', path: 'cost.money' }]],
    ['entry ""', withPatch(field({ entry: '' })), [{ code: 'bad-value', patch: 0, at: 'patches[0].entry' }]],
    ['set without value', withPatch((() => { const p = field(); delete p.value; return p; })()), [{ code: 'bad-value', patch: 0, at: 'patches[0].value', path: 'cost.money' }]],
    ['mul with "1.1"', withPatch(field({ op: 'mul', value: '1.1' })), [{ code: 'not-a-number', patch: 0, at: 'patches[0].value', path: 'cost.money' }]],
    ['path cost..money', withPatch(field({ path: 'cost..money' })), [{ code: 'bad-path', patch: 0, at: 'patches[0].path', path: 'cost..money' }]],
    ['path missing from a set', withPatch((() => { const p = field(); delete p.path; return p; })()), [{ code: 'bad-path', patch: 0, at: 'patches[0].path' }]],
    ['a clone of upgrades', withPatch({ op: 'clone', kind: 'upgrades', entry: 'ov.X', from: 'zh.U' }), [{ code: 'clone-kind', patch: 0, at: 'patches[0].kind' }]],
    ['a clone without from', withPatch({ op: 'clone', kind: 'weapons', entry: 'ov.X' }), [{ code: 'bad-value', patch: 0, at: 'patches[0].from' }]],
    ['a clone whose entry is not ov.', withPatch({ op: 'clone', kind: 'weapons', entry: 'zh.X', from: 'zh.Y' }), [{ code: 'bad-value', patch: 0, at: 'patches[0].entry' }]],
  ];
  it.each(rows)('%s', (_name, doc, expected) => {
    const got = validateOverlay(doc);
    expect(got.length).toBe(expected.length);
    for (const [i, want] of expected.entries()) expect(got[i]).toMatchObject({ severity: 'error', ...want });
    for (const g of got) expect(typeof g.message).toBe('string');
  });

  it('errors name the full path as written (literal string comparison)', () => {
    const issues = validateOverlay(withPatch(field({ path: 'weaponSets[key=upgraded].weapons[slot=primary]..ref' })));
    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toBe('weaponSets[key=upgraded].weapons[slot=primary]..ref');
    expect(issues[0]).toMatchObject({ code: 'bad-path', overlay: 'ov-test', patch: 0, at: 'patches[0].path', kind: 'objects', entry: 'zh.A' });
  });

  it('two patches on the same field are a warning and the document is otherwise valid', () => {
    const d = { ...valid(), patches: [field({ value: 1 }), field({ value: 2 })] };
    const issues = validateOverlay(d);
    expect(issues).toEqual([expect.objectContaining({ severity: 'warning', code: 'repeated-path', overlay: 'ov-test', patch: 1, at: 'patches[1].path', path: 'cost.money' })]);
    // the same field spelled two ways is still the same field
    const e = { ...valid(), patches: [field({ path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'a' }), field({ path: 'weaponSets[key=].weapons[slot=primary].ref', value: 'b' })] };
    expect(validateOverlay(e).map((i) => i.code)).toEqual(['repeated-path']);
  });

  it('reports every problem of one patch, in document order', () => {
    const issues = validateOverlay(withPatch({ op: 'mul', kind: 'unit', entry: '', path: 'a..b', value: 'x', extra: 1 }));
    expect(issues.map((i) => `${i.code}@${i.at}`)).toEqual([
      'bad-kind@patches[0].kind', 'unknown-key@patches[0].extra', 'bad-value@patches[0].entry', 'bad-path@patches[0].path', 'not-a-number@patches[0].value',
    ]);
  });

  it('source and madeAgainst are checked', () => {
    expect(validateOverlay({ ...valid(), source: { tool: 'x', ref: null, exportedAt: '2026-10-19T21:00:00Z' } }).map((i) => i.at)).toEqual(['source.tool']);
    expect(validateOverlay({ ...valid(), source: { tool: 'hand', ref: 3, exportedAt: 'yesterday' } }).map((i) => i.at)).toEqual(['source.ref', 'source.exportedAt']);
    expect(validateOverlay({ ...valid(), madeAgainst: { contentHash: '' } }).map((i) => i.at)).toEqual(['madeAgainst.contentHash']);
    expect(validateOverlay({ ...valid(), madeAgainst: { contentHash: 'a', x: 1 } }).map((i) => `${i.code}@${i.at}`)).toEqual(['unknown-key@madeAgainst.x']);
  });

  it('the JSON Schema file is rendered from the tables', () => {
    const text = readFileSync(join(repo, 'packages/packs/schemas/overlay.schema.json'), 'utf8');
    expect(text).toBe(renderOverlaySchema());
    const s = JSON.parse(text) as Doc;
    expect(s.properties.patches.items.oneOf).toHaveLength(3);
    expect(s.properties.patches.items.oneOf[2].properties.kind.enum).toEqual(['weapons', 'armors', 'locomotors', 'objects']);
  });
});

// What a release leaves out (reachable.ts). A wrong exclusion is an invisible unit, so the first group runs on the committed ruleset: every art the page can ask for stays.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentIndexV0, ContentUnitV0 } from '@threat-command/packs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildContentIndex } from '../contentIndex';
import type { GroupSpec, ShipFile } from '../contentIndex';
import { reachableArt, trimIndex } from '../reachable';
import { trimRelease, verifyDirectory } from '../ship';

const REPO = fileURLToPath(new URL('../../..', import.meta.url));
const RULES = join(REPO, 'content/packs/u2050-rules');
const enc = (v: unknown): Uint8Array => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));

/** A release of one pack "p": per id a model of its own, one texture all of them share, a close-up for each. */
function synthetic(ids: readonly string[]): { index: ContentIndexV0; files: Map<string, Uint8Array> } {
  const files: ShipFile[] = [];
  const add = (path: string, bytes: Uint8Array): string => { files.push({ pack: 'p', path, bytes }); return `p:${path}`; };
  const groups: GroupSpec[] = [];
  const units: Record<string, ContentUnitV0> = {};
  const shared = add('textures/shared.ktx2', enc('shared'));
  for (const id of ids) {
    const vs = add(`visual-states/${id}.json`, enc({ parts: [{ states: [{ model: null, animations: [] }] }] }));
    groups.push({ id: `unit:${id}`, kind: 'unit', lod: 'game', files: [vs, add(`models/${id}.bin`, enc(`game ${id}`)), shared] });
    groups.push({ id: `closeup:${id}`, kind: 'closeup', lod: 'close', optional: true, files: [add(`models/${id}.close`, enc(`close ${id}`))] });
    units[id] = { pack: 'p', group: `unit:${id}`, closeup: `closeup:${id}` };
  }
  const core = [
    add('bindings.json', enc({ schema: 'gen.skin-bindings/0', bindings: Object.fromEntries(ids.map((id) => [id, { visualStates: `visual-states/${id}.json` }])) })),
    add('units.json', enc({ schema: 'gen.units/0', factions: [], units: ids.map((id) => ({ id })) })),
  ];
  groups.push({ id: 'core', kind: 'core', files: core });
  const index = buildContentIndex({ game: '2050', version: 'synthetic-1', engine: '0.1', files, groups, units });
  return { index, files: new Map(files.map((f) => [createHash('sha256').update(f.bytes).digest('hex'), f.bytes])) };
}

const bindings = (JSON.parse(readFileSync(join(RULES, 'unit-bindings.json'), 'utf8')) as { bindings: Record<string, { art: string; wreck?: string | null }> }).bindings;
const objects = (JSON.parse(readFileSync(join(RULES, 'rules/objects.json'), 'utf8')) as { entries: { id: string }[] }).entries;

describe('the committed ruleset: nothing the page can ask for is left out', () => {
  const asked = Object.entries(bindings).flatMap(([template, b]) => [[template, b.art], ...(typeof b.wreck === 'string' ? [[`wreck of ${template}`, b.wreck]] : [])] as [string, string][]);
  const ids = [...new Set([...asked.map(([, art]) => art), ...objects.map((o) => o.id), 'u2050.NothingShowsThis'])];
  const { index, files } = synthetic(ids);
  const out = trimIndex(index, reachableArt(RULES), (h) => files.get(h)!).index;

  it('every template\'s art and wreck is still listed, with its files', () => {
    expect(asked.length).toBeGreaterThan(200);
    const missing = asked.filter(([, art]) => out.units[art] === undefined || !(out.groups[out.units[art]!.group]?.files ?? []).includes(`p:models/${art}.bin`) || out.packs['p']?.[`models/${art}.bin`] === undefined);
    expect(missing).toEqual([]);
  });

  it('a ruleset object\'s own art is kept before it is bound; art of no object and no binding is left out', () => {
    expect(out.units['u2050.ScrapRainPile']).toBeDefined(); // an object with no binding
    expect(out.units['u2050.NothingShowsThis']).toBeUndefined();
    expect(out.groups['unit:u2050.NothingShowsThis']).toBeUndefined();
    expect(out.groups['closeup:u2050.NothingShowsThis']).toBeUndefined();
  });
});

describe('trimming a built release', () => {
  const root = mkdtempSync(join(tmpdir(), 'gen-trim-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('drops the dead unit\'s files and names, keeps a shared file and the props, verifies, and leaves the base alone', () => {
    const { index, files } = synthetic(['u2050.Live', 'u2050.Dead', 'u2050.prop.Rock']);
    // a prop group is a `unit` group under `prop:`, chosen by maps
    const props: ContentIndexV0 = { ...index, groups: { ...index.groups, 'prop:Rock': index.groups['unit:u2050.prop.Rock']! }, units: { ...index.units, 'u2050.prop.Rock': { pack: 'p', group: 'prop:Rock' } } };
    delete props.groups['unit:u2050.prop.Rock'];
    for (const f of Object.values(props.packs['p']!)) if (f.group === 'unit:u2050.prop.Rock') f.group = 'prop:Rock';
    const base = join(root, 'base');
    mkdirSync(join(base, 'c'), { recursive: true });
    for (const [hash, bytes] of files) writeFileSync(join(base, 'c', hash), bytes);
    const baseText = JSON.stringify(props);
    writeFileSync(join(base, 'index.json'), baseText);

    const out = join(root, 'out');
    const r = trimRelease(base, out, 'synthetic-2', new Set(['u2050.Live']));
    expect(r.dropped.map((d) => d.units)).toEqual([['u2050.Dead']]);
    expect(r.dropped[0]).toMatchObject({ closeupBytes: 'close u2050.Dead'.length });
    expect(Object.keys(r.index.units).sort()).toEqual(['u2050.Live', 'u2050.prop.Rock']);
    expect(Object.keys(r.index.packs['p']!).filter((n) => n.includes('Dead'))).toEqual([]);
    expect(r.index.packs['p']!['textures/shared.ktx2']?.group).toBeDefined();
    expect(r.index.groups[r.index.packs['p']!['textures/shared.ktx2']!.group!]).toBeDefined();
    const lists = JSON.parse(readFileSync(join(out, 'c', r.index.packs['p']!['bindings.json']!.hash), 'utf8')) as { bindings: object };
    expect(Object.keys(lists.bindings).sort()).toEqual(['u2050.Live', 'u2050.prop.Rock']);
    expect(existsSync(join(out, 'c', index.packs['p']!['models/u2050.Dead.bin']!.hash))).toBe(false);
    expect(verifyDirectory(out).problems).toEqual([]);
    expect(readFileSync(join(base, 'index.json'), 'utf8')).toBe(baseText);
    expect(existsSync(join(base, 'c', index.packs['p']!['models/u2050.Dead.bin']!.hash))).toBe(true);
  });
});

const RELEASE = process.env['GEN_CONTENT_DIR'] ?? join(REPO, 'packs/2050-dist');
describe.skipIf(!existsSync(join(RELEASE, 'index.json')))('the shipped release', () => {
  it('keeps every art and wreck the bindings name', () => {
    const index = JSON.parse(readFileSync(join(RELEASE, 'index.json'), 'utf8')) as ContentIndexV0;
    const out = trimIndex(index, reachableArt(RULES), (h) => new Uint8Array(readFileSync(join(RELEASE, 'c', h)))).index;
    const asked = Object.values(bindings).flatMap((b) => [b.art, ...(typeof b.wreck === 'string' ? [b.wreck] : [])]);
    expect(asked.filter((id) => out.units[id] === undefined || out.groups[out.units[id]!.group] === undefined)).toEqual([]);
  });
});

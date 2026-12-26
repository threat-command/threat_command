// The committed data is what the tools build (no hand edits), and none of it is Zero Hour's: the pack, the roster, the manifest and the sim's own content (`World.content`) hold no `zh.` id.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileContent, fromMapPack, rulesetFromFiles } from '@threat-command/sim';
import type { SimContent } from '@threat-command/sim';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { REPO, toolchain } from './helpers';

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) filesUnder(p, out);
    else out.push(p);
  }
  return out;
}

/** Every string reachable from a value: object keys excluded, Maps and Sets walked, functions skipped, cycles cut. */
function strings(root: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') { out.push(v); return; }
    if (typeof v !== 'object' || v === null || seen.has(v)) return;
    seen.add(v);
    if (v instanceof Map) { for (const [k, x] of v) { walk(k); walk(x); } return; }
    if (v instanceof Set || Array.isArray(v)) { for (const x of v) walk(x); return; }
    for (const x of Object.values(v)) walk(x);
  };
  walk(root);
  return out;
}

describe('the committed u2050 pack', () => {
  const { all } = toolchain();

  it('is exactly what `npm run content -- build` writes: no hand edit, no stale file (and the build had no problem)', () => {
    expect(all.problems).toEqual([]);
    expect(all.files.size).toBe(25); // the pack's 19 files, the 5 generated help pages (content/help/u2050/factions*) and the AI roster report (docs/qa/2050-ai-roster.md)
    for (const [rel, text] of all.files) {
      expect(existsSync(join(REPO, rel)), rel).toBe(true);
      expect(readFileSync(join(REPO, rel), 'utf8') === text, `${rel} differs from the build: run npm run content -- build`).toBe(true);
    }
    // nothing else in the pack
    const onDisk = filesUnder(join(REPO, 'content/packs/u2050-rules')).map((p) => p.slice(REPO.length).replaceAll('\\', '/'));
    const built = [...all.files.keys()].filter((k) => k.startsWith('content/packs/u2050-rules/'));
    expect(onDisk.sort()).toEqual(built.sort());
  });

  it('holds no Zero Hour id, path or archive anywhere in its bytes or in the roster and manifest', () => {
    const files = [...filesUnder(join(REPO, 'content/packs/u2050-rules')), join(REPO, 'content/rosters/u2050-skirmish.json'), join(REPO, 'content/games/2050.json')];
    expect(files.length).toBeGreaterThan(15);
    const offenders = files.filter((f) => /(^|[^A-Za-z0-9_$])zh[.-]|\.big\b|Zero Hour|\bEA\b/.test(readFileSync(f, 'utf8')));
    expect(offenders.map((f) => f.slice(REPO.length))).toEqual([]);
  });

  it('World.content of a running 2050 world holds no `zh.` id: templates, weapons, armours, locomotors, upgrades, commands, factions, plans and the roster', async () => {
    // a real world: the committed 2-player fixture map, the committed ruleset, the engine's real parts (the host the map tools use)
    const files: Record<string, Uint8Array> = {};
    const dir = join(REPO, 'content/maps/fixtures/s-2p-12');
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const compiled = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
    const world = u2050Host().world(fromMapPack(compiled.mapInput()));
    const found = strings(world.content).filter((s) => /(^|[^A-Za-z0-9_$])zh[.-]/.test(s));
    expect(found).toEqual([]);
    // the scan sees the content: it finds the ids it should (so an empty result is not an empty walk)
    const seen = strings(world.content);
    expect(world.content.templates.length).toBe(258); /* merge: the Writ and its helpers on main (+1) */ /* K9: the Stoker (+1), 248 before; */ /* K8: the Crucible (+1), 247 before; */ /* K11: FirebreakSegment (+1), 246 before; */ /* Kiln Pyre Slag: Field_Slag, the helper the Pyre's shell makes, 244 before; */ /* O4: the four capturable map structures (tools/content/objectives.json), 235 before; O5: the sixteen garrisonable variants of the civic props (tools/content/garrisons.json), 219 before; L4: the Strike Corridor's aircraft; U2: the Canopy; U3: the Rookery; U1: the Talon and the Stratos */ // the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; FI-7 R2: the Ghost decoy; FI-7 R1: the Scrap Rain pile; FI-7 V: the Blind sight and weapon-cut helpers and the smoke segment; FI-6c-13a: the Caravan; FI-6c-1: the Trojan pulse field; the templates after the Zero Hour strip (FI-1), the Vigil's wall (FI-6a-8) and the Shade's munition (FI-6a-11) // merge with the Fray tree (251 on the Kiln track alone)
    expect(seen.length).toBeGreaterThan(5000);
    expect(seen).toContain('u2050.Sabre');
    expect(seen).toContain('u2050.Weapon_Coilgun');
    expect(seen).toContain('u2050.FactionKiln');
    expect(seen.filter((x) => x.startsWith('u2050.')).length / seen.length).toBeGreaterThan(0.15); // A1a: Argent's three general plans add script and team names (not ids), so the share is under a fifth
  }, 60_000);

  it('the scan would find one: a `zh.` id planted in a copy of the ruleset is reported', () => {
    const files = JSON.parse(JSON.stringify(all.built.files));
    files.objects.entries[0].prerequisites.push({ anyOfObjects: ['zh.AmericaPowerPlant'] });
    const content = compileContent(rulesetFromFiles(files));
    expect(strings(content).filter((s) => /(^|[^A-Za-z0-9_$])zh[.-]/.test(s))).toEqual(['zh.AmericaPowerPlant']);
  });

  it('the 2050 manifest names the u2050 packs and the roster, offers the sides of the ruleset, and has no install layer', () => {
    const manifest = JSON.parse(readFileSync(join(REPO, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>;
    const game = contentSetOf(manifest);
    expect(game).toMatchObject({ id: '2050', namespace: 'u2050', layout: { rules: 'u2050-rules' }, roster: 'u2050-skirmish', ui: { kind: 'html' } });
    for (const layer of manifest['layers'] as Record<string, unknown>[]) expect('install' in layer).toBe(false);
    expect(existsSync(join(REPO, 'content/rosters', `${game.roster}.json`))).toBe(true);
    expect(existsSync(join(REPO, 'content/packs', game.layout.rules))).toBe(true);
  });
});

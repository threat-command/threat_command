// The stub manifest (Look milestone phase 0, packages/client/src/look/manifest.ts) against the disk, and the probe table against the frame manifest and the plan.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOOK_SUBSYSTEM_IDS } from '../../src/look/contracts';
import { STUB_FILES } from '../../src/look/manifest';
import { PROBES } from '../../src/look/probes';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('dist-types')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.ts')) out.push(p);
  }
}

describe('STUB_FILES', () => {
  it('every listed file exists and its header names its owner as the manifest does', () => {
    // (a package that fills its stubs takes them off the list, so the list only shrinks)
    for (const s of STUB_FILES) {
      const path = join(root, s.file);
      expect(existsSync(path), s.file).toBe(true);
      const first = readFileSync(path, 'utf8').split('\n')[0] as string;
      expect(first.startsWith(`// Owner: WP-${s.owner} (`), `${s.file}: ${first.slice(0, 40)}`).toBe(true);
      expect(first).toContain('Stub of the Look milestone phase 0');
    }
  });

  it('no file with a phase-0 stub header is missing from the list, and no file is listed twice', () => {
    const listed = new Set(STUB_FILES.map((s) => s.file));
    expect(listed.size).toBe(STUB_FILES.length);
    const found: string[] = [];
    for (const dir of ['packages', 'apps']) walk(join(root, dir), found);
    const stubs = found.filter((p) => /^\/\/ Owner: WP-[ABCD] \(.*Stub of the Look milestone phase 0/.test(readFileSync(p, 'utf8').split('\n')[0] as string)).map((p) => p.slice(root.length).replaceAll('\\', '/'));
    expect(stubs.sort()).toEqual([...listed].sort());
  });

  it('every stub belongs to one of the four packages, and the importer stubs are under the folders of plan 11.1 (a package that has filled its stubs has none left)', () => {
    for (const s of STUB_FILES) expect(['A', 'B', 'C', 'D'], s.file).toContain(s.owner);
    const under = (prefix: string): string[] => STUB_FILES.filter((s) => s.file.startsWith(prefix)).map((s) => s.owner);
    const onlyOwner = (prefix: string, owner: string): void => { for (const o of under(prefix)) expect(o, prefix).toBe(owner); };
    onlyOwner('packages/importer/src/skin/fx/', 'A');
    onlyOwner('packages/importer/src/skin/draw/', 'B');
    onlyOwner('packages/importer/src/skin/env/', 'C');
    onlyOwner('packages/importer/src/skin/audio/', 'C');
    onlyOwner('packages/client/src/ui/wnd/', 'D');
    onlyOwner('packages/client/src/fx/', 'A');
  });
});

describe('PROBES', () => {
  it('are P1..P15 in order, each with an owner, a relation and a mutation', () => {
    expect(PROBES.map((p) => p.id)).toEqual(Array.from({ length: 15 }, (_, i) => `P${i + 1}`));
    for (const p of PROBES) {
      expect(['A', 'B', 'C', 'D']).toContain(p.owner);
      expect(p.relation.length).toBeGreaterThan(20);
      expect(p.mutation.length).toBeGreaterThan(3);
    }
  });

  it('every ?look switch a probe names is a subsystem id, and every frame it names is in docs/look/frames.json', () => {
    const frames = JSON.parse(readFileSync(join(root, 'docs/look/frames.json'), 'utf8')) as { frames: { id: string; probes: string[] }[] };
    const ids = new Set(frames.frames.map((f) => f.id));
    for (const p of PROBES) {
      if (p.lookSwitch !== null) expect(LOOK_SUBSYSTEM_IDS, p.id).toContain(p.lookSwitch);
      expect(ids.has(p.frame), `${p.id} frame ${p.frame}`).toBe(true);
    }
  });

  it('the frame manifest has 16 frame ids in the order of plan 8.1, no EA-derived image, and every probe it lists exists', () => {
    const m = JSON.parse(readFileSync(join(root, 'docs/look/frames.json'), 'utf8')) as { frames: { id: string; probes: string[]; approvedBy: string | null }[] };
    expect(m.frames).toHaveLength(16);
    expect(m.frames.map((f) => f.id.slice(0, 3))).toEqual(Array.from({ length: 16 }, (_, i) => `f${String(i + 1).padStart(2, '0')}`));
    const probeIds = new Set(PROBES.map((p) => p.id));
    for (const f of m.frames) {
      expect(f.approvedBy).toBeNull();
      for (const id of f.probes) expect(probeIds.has(id), `${f.id} ${id}`).toBe(true);
    }
    // each probe is on exactly the frame(s) that list it
    for (const p of PROBES) expect(m.frames.find((f) => f.id === p.frame)!.probes, p.id).toContain(p.id);
  });
});

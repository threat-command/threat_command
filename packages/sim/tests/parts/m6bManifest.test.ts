// The Milestone 6b manifest (parts/m6bManifest.ts): one row per engine type of gen.rules/4, each pointing at a stub file and a spec page that exist.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIM_COMPONENT_TYPES_V4 } from '@threat-command/packs/sim';
import { M6B_FRAGMENTS, M6B_MANIFEST } from '../../src';
import { compileContent } from '../../src';
import { m6bParts } from '../../src/parts';
import { m6bRuleset } from './../fixtures/m6b'; // the phase 0 ruleset itself: the work packages' own fixtures (m6bEngine) configure their modules on purpose

const src = resolve(__dirname, '../../src');
const root = resolve(__dirname, '../../../..');

describe('M6B_MANIFEST', () => {
  it('has one row per V4 engine type plus the stealth detector, no duplicates', () => {
    const types = M6B_MANIFEST.map((r) => r.type);
    expect(new Set(types).size).toBe(types.length);
    expect(SIM_COMPONENT_TYPES_V4).toHaveLength(57);
    for (const t of SIM_COMPONENT_TYPES_V4) expect(types, t).toContain(t);
    expect(M6B_MANIFEST.length).toBe(58);
  });

  it('every row names an owner, an existing source file and an existing spec page', () => {
    for (const r of M6B_MANIFEST) {
      expect(['A', 'B', 'C']).toContain(r.owner);
      expect(existsSync(resolve(src, r.file)), `${r.type}: ${r.file}`).toBe(true);
      expect(existsSync(resolve(root, r.spec)), `${r.type}: ${r.spec}`).toBe(true);
    }
  });

  it('each stub file carries its owner in the header', () => {
    for (const r of M6B_MANIFEST) {
      const first = readFileSync(resolve(src, r.file), 'utf8').split('\n')[0] ?? '';
      if (first.includes('stub from Milestone 6b phase 0')) expect(first, r.file).toContain(`Owner: WP-${r.owner}`);
    }
  });
});

describe('the three fragments', () => {
  it('register a factory only for content that configures its type (an old pack keeps its hashes)', () => {
    expect(M6B_FRAGMENTS).toHaveLength(3);
    // a gen.rules/3 pack names the v4 module types with an empty config: no WP-B v4 type is registered for it (the stealth detector, mapped since gen.rules/3, is)
    const v3 = m6bRuleset();
    for (const o of v3.objects ?? []) {
      for (const c of (o.components ?? []) as { type: string; config: unknown }[]) {
        if (SIM_COMPONENT_TYPES_V4.includes(c.type as never)) c.config = {};
      }
    }
    const emptied = m6bParts(compileContent(v3)).factories.map((f) => f.type);
    expect(emptied.filter((t) => (SIM_COMPONENT_TYPES_V4 as readonly string[]).includes(t))).toEqual([]);
    const manifest = new Set(M6B_MANIFEST.map((r) => r.type));
    const registered = m6bParts(compileContent(m6bRuleset())).factories.map((f) => f.type);
    for (const t of registered) expect(manifest.has(t), t).toBe(true);
    expect(new Set(registered).size).toBe(registered.length);
  });
});

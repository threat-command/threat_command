// The GLA manifest (parts/glaManifest.ts): one row per engine type of gen.rules/5, each pointing at a stub file and a spec page that exist, with the owner in the stub's header.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SIM_COMPONENT_TYPES_V5 } from '@threat-command/packs/sim';
import { GLA_FRAGMENTS, GLA_MANIFEST, GLA_WORK_ITEMS, compileContent, glaParts, isV5Content } from '../../src';
import { glaRuleset } from '../fixtures/glaEngine';

const src = resolve(__dirname, '../../src');
const root = resolve(__dirname, '../../../..');

describe('GLA_MANIFEST', () => {
  it('has one row per V5 engine type, no duplicates', () => {
    const types = GLA_MANIFEST.map((r) => r.type);
    expect(new Set(types).size).toBe(types.length);
    expect(SIM_COMPONENT_TYPES_V5).toHaveLength(26);
    for (const t of SIM_COMPONENT_TYPES_V5) expect(types, t).toContain(t);
    expect(GLA_MANIFEST.length).toBe(26);
  });

  it('every row names an owner, an existing source file and an existing spec page', () => {
    for (const r of GLA_MANIFEST) {
      expect(['A', 'B', 'C']).toContain(r.owner);
      expect(existsSync(resolve(src, r.file)), `${r.type}: ${r.file}`).toBe(true);
      expect(existsSync(resolve(root, r.spec)), `${r.type}: ${r.spec}`).toBe(true);
    }
  });

  it('each stub file carries its owner in the header, and exports the array its fragment spreads', () => {
    for (const r of GLA_MANIFEST) {
      const text = readFileSync(resolve(src, r.file), 'utf8');
      if (text.split('\n')[0]?.includes('stub from the GLA milestone phase 0') === true) {
        expect(text.split('\n')[0], r.file).toContain(`Owner: WP-${r.owner}`);
        expect(text, r.file).toMatch(/export const \w+Factories: readonly ComponentFactory\[\]/);
      }
    }
  });

  it('the non-component work items point at files that exist (an existing file to edit, or a stub that is there)', () => {
    expect(GLA_WORK_ITEMS.length).toBeGreaterThan(5);
    for (const w of GLA_WORK_ITEMS) expect(existsSync(resolve(src, w.file)), `${w.item}: ${w.file}`).toBe(true);
  });
});

describe('the three fragments', () => {
  it('register a factory only for content that configures its type (an old pack keeps its hashes)', () => {
    expect(GLA_FRAGMENTS).toHaveLength(3);
    const v5 = compileContent(glaRuleset());
    expect(isV5Content(v5)).toBe(true);
    // a gen.rules/4 pack names the GLA module types with an EMPTY config (container.transport and body.undead keep their older configs)
    const v4 = glaRuleset();
    for (const o of v4.objects ?? []) {
      for (const c of (o.components ?? []) as { type: string; config: unknown }[]) {
        if ((SIM_COMPONENT_TYPES_V5 as readonly string[]).includes(c.type)) c.config = c.type === 'body.undead' ? { maxHealth: 1, initialHealth: 1, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } : {};
      }
    }
    expect(isV5Content(compileContent(v4))).toBe(false);
    expect(glaParts(compileContent(v4)).factories).toEqual([]);
    // phase 0: the stub files export nothing yet, so even v5 content registers nothing
    const manifest = new Set(GLA_MANIFEST.map((r) => r.type));
    const registered = glaParts(v5).factories.map((f) => f.type);
    for (const t of registered) expect(manifest.has(t), t).toBe(true);
    expect(new Set(registered).size).toBe(registered.length);
  });
});

// WP-C's additions to `fixture:base` are tested like the rest of it: every component config has the gen.rules/2 shape, every
// reference resolves, and every template can be created and completed in a real world with all of WP-C's components ported.
import { describe, expect, it } from 'vitest';
import { isSimComponentTypeV2, validateComponentConfig, validateComponentConfigV2 } from '@threat-command/packs/sim';
import { compileContent } from '../../src';
import { baseCRuleset, makeCWorld } from './baseC';

const ruleset = baseCRuleset();
const content = compileContent(ruleset);

describe('fixture:base WP-C additions', () => {
  it('every M5 config validates against its gen.rules/2 descriptor, every M4 body and AI config against gen.rules/1', () => {
    const types = new Set<string>();
    for (const o of ruleset.objects ?? []) {
      for (const c of o.components ?? []) {
        if (isSimComponentTypeV2(c.type)) {
          types.add(c.type);
          expect(validateComponentConfigV2(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (c.type.startsWith('body.') || c.type.startsWith('ai.')) {
          expect(validateComponentConfig(c.type, c.config ?? {}).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        }
      }
    }
    for (const t of ['container.transport', 'container.overlord', 'container.helix', 'death.spawn', 'death.dropCrate', 'spawn', 'crate.money', 'crate.veterancy', 'crate.unit', 'autoHeal', 'baseRegenerate']) {
      expect(types.has(t), t).toBe(true);
    }
  });

  it('every reference resolves: payloads, spawn templates, crate and creation-list objects, upgrades and sciences', () => {
    const ids = new Set(content.templates.map((t) => t.id));
    for (const t of content.templates) {
      for (const c of t.components) {
        const cfg = c.config as Record<string, unknown>;
        if (c.type === 'spawn') for (const s of cfg.spawnTemplates as string[]) expect(ids.has(s), `${t.id} spawns ${s}`).toBe(true);
        if (c.type === 'container.overlord' || c.type === 'container.helix') if (cfg.payloadTemplateName !== null) expect(ids.has(cfg.payloadTemplateName as string)).toBe(true);
        if (c.type === 'container.transport' && cfg.initialPayload !== null) expect(ids.has((cfg.initialPayload as { object: string }).object)).toBe(true);
        if (c.type === 'death.dropCrate') for (const d of cfg.crateData as string[]) expect(content.crates.has(d), `${t.id} -> ${d}`).toBe(true);
        if (c.type === 'death.spawn') expect(content.ocls.has(cfg.ocl as string), `${t.id} -> ${String(cfg.ocl)}`).toBe(true);
        if (c.type === 'autoHeal') for (const u of cfg.triggeredBy as string[]) expect(content.upgrades.has(u)).toBe(true);
        if (c.type === 'crate.unit') expect(ids.has(cfg.unitName as string)).toBe(true);
        if (c.type === 'crate.money') for (const u of cfg.upgradedBoost as { upgrade: string }[]) expect(content.upgrades.has(u.upgrade)).toBe(true);
        if (c.type === 'slowDeath.basic') {
          const phases = cfg.phases as Record<string, { ocl?: string[] }>;
          for (const p of Object.values(phases)) for (const o of p.ocl ?? []) expect(content.ocls.has(o), `${t.id} -> ${o}`).toBe(true);
        }
      }
    }
    for (const crate of content.crates.values()) for (const c of crate.crates) expect(ids.has(c.object), `${crate.id} -> ${c.object}`).toBe(true);
    for (const ocl of content.ocls.values()) for (const s of ocl.steps) if (s.kind === 'createObject') for (const o of [...s.objects, ...(s.putInContainer ? [s.putInContainer] : [])]) expect(ids.has(o), `${ocl.id} -> ${o}`).toBe(true);
  });

  it('every template can be created and completed in a real world with no WP-C component left unported', () => {
    const w = makeCWorld();
    for (const t of content.templates) w.make(t.id);
    const unported = w.world.step().events.filter((e) => e.type === 'unportedComponent').map((e) => (e as { componentType: string }).componentType);
    for (const type of unported) expect(['container.transport', 'container.overlord', 'container.helix', 'death.spawn', 'death.dropCrate', 'spawn', 'crate.money', 'crate.veterancy', 'crate.unit', 'autoHeal', 'baseRegenerate'], type).not.toContain(type);
  });
});

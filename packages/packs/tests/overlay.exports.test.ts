// The overlay API is exported from both packs entries (`@threat-command/packs` and `@threat-command/packs/sim`) and the document types are consistent (M7 phase 0).
import { describe, expect, it } from 'vitest';
import * as root from '../src/index';
import * as sim from '../src/sim';
import {
  OVERLAY_CLONE_PREFIX, OVERLAY_ERROR_CODES, OVERLAY_ID_PATTERN, OVERLAY_OPS, OVERLAY_SCHEMA, OVERLAY_SOURCE_TOOLS, OVERLAY_WARNING_CODES, traceKey,
} from '../src/overlay';

const NAMES = [
  'OVERLAY_SCHEMA', 'OVERLAY_KINDS', 'OVERLAY_OPS', 'OVERLAY_ID_PATTERN', 'OVERLAY_ARRAY_KEYS', 'OVERLAY_REF_FIELDS', 'parsePath', 'formatPath', 'patternOf', 'selectorText',
  'targetsMatch', 'parseTargetsRange', 'schemaMajorOf', 'validateOverlay', 'applyOverlays', 'migrateOverlay', 'stackHash', 'traceKey', 'arrayKeyRow', 'refFieldRow', 'isImmutablePath',
] as const;

describe('overlay exports', () => {
  it('both entries export the whole overlay API, the same functions', () => {
    for (const name of NAMES) {
      expect(name in root, `@threat-command/packs ${name}`).toBe(true);
      expect(name in sim, `@threat-command/packs/sim ${name}`).toBe(true);
      expect((root as Record<string, unknown>)[name], name).toBe((sim as Record<string, unknown>)[name]);
    }
  });

  it('the vocabulary is the spec', () => {
    expect(OVERLAY_SCHEMA).toBe('gen.overlay/1');
    expect([...OVERLAY_OPS]).toEqual(['set', 'add', 'mul', 'clone']);
    expect([...OVERLAY_SOURCE_TOOLS]).toEqual(['game-panel', 'generals-forge', 'mod-app', 'hand']);
    expect(OVERLAY_CLONE_PREFIX).toBe('ov.');
    expect([...OVERLAY_ERROR_CODES, ...OVERLAY_WARNING_CODES]).toHaveLength(25);
    expect(new Set([...OVERLAY_ERROR_CODES, ...OVERLAY_WARNING_CODES]).size).toBe(25);
    expect([...OVERLAY_WARNING_CODES]).toEqual(['repeated-path', 'base-changed', 'clone-reused']);
  });

  it('overlay ids: 1 to 64 of [a-z0-9-], not starting with a hyphen', () => {
    for (const ok of ['m7-gate', 'a', '0', 'a'.repeat(64), 'owner-crusader-buff']) expect(OVERLAY_ID_PATTERN.test(ok), ok).toBe(true);
    for (const bad of ['', '-a', 'A', 'a_b', 'a.b', 'a'.repeat(65), 'a b']) expect(OVERLAY_ID_PATTERN.test(bad), bad).toBe(false);
  });

  it('trace keys are kind|entry|path', () => {
    expect(traceKey('weapons', 'zh.TomahawkMissileWeapon', 'range')).toBe('weapons|zh.TomahawkMissileWeapon|range');
  });
});

// The faction documents read together with the assignments.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACTIONS, loadFactionDoc, parseFactionDoc, pascal } from '../lib/factionDocs';
import { buildModel, loadAssignments, ModelError } from '../lib/model';
import type { Assignments } from '../lib/model';
import { clone, REPO, toolchain } from './helpers';

describe('the faction documents', () => {
  it('parse, and hold the entries the Zero Hour strip leaves: Argent 37, Kiln 29, Fray 35, and the 23 of Null Directive', () => {
    const counts = Object.fromEntries(toolchain().models.map((m) => [m.slug, m.entries.length]));
    expect(counts).toEqual({ argent: 39, kiln: 32, fray: 35, 'null-directive': 23 }); // K10: the Cinder (hidden until Firestorm adds it, K12); K9: the Stoker (hidden until the Host adds it, K12); K8: the Crucible (hidden until Ironclad adds it, K12); FI-7 R2: the Ghost (hidden, made by the power); generals U2: the Canopy (hidden until the Hardlight general adds it) // U3: the Rookery (hidden, the Netrunner general's carrier); FI-7 R2: the Ghost (hidden, made by the power) // merge with the Fray tree (32 on the Kiln track alone)
  });

  it('a document with a duplicate slug, a missing cost or a non-array section is refused with the entry named', () => {
    const doc = JSON.parse(readFileSync(join(REPO, 'docs/skins/2050/argent.json'), 'utf8'));
    const dup = clone(doc);
    dup.units.push({ ...dup.units[0] });
    expect(() => parseFactionDoc('argent', dup)).toThrow(/duplicate slug "warden"/);
    const noCost = clone(doc);
    delete noCost.units[1].cost;
    expect(() => parseFactionDoc('argent', noCost)).toThrow(/units "lancer" needs a numeric cost/);
    const broken = clone(doc);
    broken.structures = {};
    expect(() => parseFactionDoc('argent', broken)).toThrow(/structures must be an array/);
    expect(() => parseFactionDoc('kiln', doc)).toThrow(/the slug must match the file/);
  });

  it('turns names into the ids the shipped unit packs use', () => {
    expect(pascal('Command Hub')).toBe('CommandHub');
    expect(pascal('Anvil Rotary Gun')).toBe('AnvilRotaryGun');
    expect(pascal('Sabre')).toBe('Sabre');
  });
});

describe('assignments', () => {
  const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];

  it('give every entry of the documents an archetype, and the ids are unique across the three factions', () => {
    const models = buildModel(docs, loadAssignments(REPO));
    const ids = models.flatMap((m) => m.entries.map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('u2050.Sabre');
  });

  it('an entry without an archetype is refused, naming faction and slug', () => {
    const a: Assignments = clone(loadAssignments(REPO));
    delete a.factions['kiln']!.assign['ram'];
    expect(() => buildModel(docs, a)).toThrow(new ModelError('kiln/ram: no archetype in assignments.json'));
  });

  it('an assignment for an entry the document does not have is refused', () => {
    const a: Assignments = clone(loadAssignments(REPO));
    a.factions['fray']!.assign['phantom'] = 'infantry.line';
    expect(() => buildModel(docs, a)).toThrow(/fray: assignments.json names "phantom", which the document does not have/);
  });

  it('a role that names a missing structure is refused', () => {
    const a: Assignments = clone(loadAssignments(REPO));
    a.factions['argent']!.roles['power'] = 'cold-fusion';
    expect(() => buildModel(docs, a)).toThrow(/argent: role power names "cold-fusion"/);
  });
});

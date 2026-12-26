// Keeps schemas/*.schema.json in sync with the hand-written validator (SHAPES table).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_CONFIG_DESCRIPTORS, SIM_COMPONENT_TYPES, renderSimComponentsSchema } from '../src/simComponents';
import {
  ANIMATION_MODES, PACK_KINDS, REPORT_FILE_KINDS, REPORT_FILE_STATUSES, REPORT_OBJECT_STATUSES, RENDERERS, SHAPES, TURRET_SLOTS,
} from '../src/validate';
import {
  AUTO_RELOAD_VALUES, BUILDABLE_VALUES, ENTRY_SHAPE, FIELDS, GEOMETRY_SHAPES, GROUP_PRIORITY_VALUES, LOCOMOTOR_SET_NAMES, PRE_ATTACK_TYPES, RULES_KINDS, RULES_KINDS_V2, RULES_KINDS_V3,
  RULES_SCHEMA_FILES, UPGRADE_TYPE_VALUES, WEAPON_SLOT_NAMES, renderRulesSchema,
} from '../src/validateRules';

const dir = new URL('../schemas/', import.meta.url);
type Json = Record<string, any>;
const files = readdirSync(dir).filter((f) => f.endsWith('.schema.json')).sort();
const schemas = new Map<string, Json>(files.map((f) => [f, JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Json]));

/** Every object schema in a file: the root plus every $defs entry, each tagged with x-shape. */
function shapesIn(schema: Json): Array<{ where: string; def: Json }> {
  return [{ where: '(root)', def: schema }, ...Object.entries<Json>(schema.$defs ?? {}).map(([name, def]) => ({ where: `$defs.${name}`, def }))]
    .filter((e) => e.def['x-shape'] !== undefined);
}

describe('JSON Schema files match the validator', () => {
  it('there is one schema file per document type', () => {
    expect(files).toEqual([
      'audio-links.schema.json', 'audio.schema.json', 'damage-fx.schema.json', 'environment.schema.json', 'fx.schema.json', 'import-report.schema.json', 'lod.schema.json',
      'map-biome.schema.json', 'map-library.schema.json', 'map-look-v1.schema.json', 'map-look.schema.json', 'map-palette.schema.json', 'map-report.schema.json',
      'map-share.schema.json', 'map-src.schema.json', 'map-v1.schema.json', 'map-v2.schema.json', 'map-v3.schema.json', 'map-v4.schema.json', 'map.schema.json',
      'mapgen-settings.schema.json', 'maps-v1.schema.json', 'maps.schema.json', 'music.schema.json', 'object-fx.schema.json', 'overlay.schema.json', 'pack.schema.json',
      'particles.schema.json', 'provenance.schema.json', 'roads.schema.json', 'rules-report.schema.json', 'rules-v2.schema.json', 'rules-v3.schema.json', 'rules-v4.schema.json',
      'rules-v5.schema.json', 'rules-v6.schema.json', 'rules.schema.json', 'sim-components.schema.json', 'skin-bindings.schema.json', 'skin-unmapped.schema.json', 'strings.schema.json',
      'terrain-types.schema.json', 'ui-cameos.schema.json', 'ui-fonts.schema.json', 'ui-images.schema.json', 'ui-layout.schema.json', 'ui-multiplayer.schema.json',
      'ui-schemes.schema.json', 'units.schema.json', 'visual-states-v1.schema.json', 'visual-states.schema.json', 'water.schema.json',
    ]);
  });

  it('every shape in the validator table appears in exactly one schema file', () => {
    const seen = new Map<string, number>();
    for (const s of schemas.values()) for (const { def } of shapesIn(s)) seen.set(def['x-shape'], (seen.get(def['x-shape']) ?? 0) + 1);
    const expected = Object.keys(SHAPES);
    // 'generator' legitimately appears in both pack and import-report.
    for (const name of expected) expect(seen.get(name), name).toBeGreaterThanOrEqual(1);
    expect([...seen.keys()].sort()).toEqual([...expected].sort());
  });

  for (const [file, schema] of schemas) {
    for (const { where, def } of shapesIn(schema)) {
      const shape = def['x-shape'] as keyof typeof SHAPES;
      it(`${file} ${where} (${shape}): required keys equal the validator's`, () => {
        expect([...def.required].sort()).toEqual([...SHAPES[shape].required].sort());
      });
      it(`${file} ${where} (${shape}): properties equal required + optional, no extras allowed`, () => {
        expect(Object.keys(def.properties).sort()).toEqual([...SHAPES[shape].required, ...SHAPES[shape].optional].sort());
        expect(def.additionalProperties).toBe(false);
      });
    }
  }

  it('enum values match the validator', () => {
    const vs = schemas.get('visual-states.schema.json') as Json;
    const rep = schemas.get('import-report.schema.json') as Json;
    expect(vs.$defs.part.properties.renderer.enum).toEqual([...RENDERERS]);
    expect(vs.$defs.state.properties.animationMode.enum).toEqual([...ANIMATION_MODES]);
    expect(vs.$defs.turret.properties.slot.enum).toEqual([...TURRET_SLOTS]);
    expect((schemas.get('pack.schema.json') as Json).properties.kind.enum).toEqual([...PACK_KINDS]);
    expect(rep.$defs.reportFile.properties.kind.enum).toEqual([...REPORT_FILE_KINDS]);
    expect(rep.$defs.reportFile.properties.status.enum).toEqual([...REPORT_FILE_STATUSES]);
    expect(rep.$defs.reportObject.properties.status.enum).toEqual([...REPORT_OBJECT_STATUSES]);
  });

  it('schema literals match what the validator requires', () => {
    expect((schemas.get('units.schema.json') as Json).properties.schema.const).toBe('gen.units/0');
    expect((schemas.get('pack.schema.json') as Json).properties.schema.const).toBe('gen.pack/0');
    expect((schemas.get('skin-bindings.schema.json') as Json).properties.schema.const).toBe('gen.skin-bindings/0');
    expect((schemas.get('visual-states.schema.json') as Json).properties.schema.const).toBe('gen.visual-states/0');
    expect((schemas.get('import-report.schema.json') as Json).properties.schema.const).toBe('gen.import-report/0');
  });

  it('schema literals of the ruleset files match the validator', () => {
    expect((schemas.get('rules.schema.json') as Json).properties.schema.const).toBe('gen.rules/1');
    expect((schemas.get('skin-unmapped.schema.json') as Json).properties.schema.const).toBe('gen.skin-unmapped/0');
    expect((schemas.get('provenance.schema.json') as Json).properties.schema.const).toBe('gen.provenance/0');
    expect((schemas.get('rules-report.schema.json') as Json).properties.schema.const).toBe('gen.rules-report/0');
  });
});

describe('ruleset schemas are rendered from the validator tables', () => {
  const ruleFiles = Object.keys(RULES_SCHEMA_FILES);

  it('there are exactly nine ruleset schema files', () => {
    expect(ruleFiles.sort()).toEqual(['provenance.schema.json', 'rules-report.schema.json', 'rules-v2.schema.json', 'rules-v3.schema.json', 'rules-v4.schema.json', 'rules-v5.schema.json', 'rules-v6.schema.json', 'rules.schema.json', 'skin-unmapped.schema.json']);
  });

  for (const file of ruleFiles) {
    it(`${file} on disk equals the rendering of SHAPES + FIELDS (set UPDATE_SCHEMAS=1 to rewrite)`, () => {
      const rendered = renderRulesSchema(file);
      if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL(file, dir), rendered);
      expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).toEqual(JSON.parse(rendered));
    });
  }

  it('every shape with a field table lists exactly the keys SHAPES requires or allows', () => {
    const withFields = Object.keys(FIELDS);
    expect(withFields.length).toBeGreaterThan(40);
    for (const shape of withFields) {
      expect(Object.keys(FIELDS[shape as keyof typeof SHAPES]!).sort(), shape).toEqual([...SHAPES[shape as keyof typeof SHAPES].required, ...SHAPES[shape as keyof typeof SHAPES].optional].sort());
    }
  });

  it('every ruleset shape in SHAPES has a field table and is defined in a ruleset schema file', () => {
    const oldShapes = new Set(['packManifest', 'dependency', 'generator', 'units', 'faction', 'unit', 'bindings', 'binding', 'visualStates', 'part', 'attachTo',
      'state', 'transition', 'animRef', 'turret', 'importReport', 'reportArchive', 'reportExcluded', 'reportFile', 'reportObject', 'reportDiagnostic']);
    const defined = new Set<string>();
    for (const f of ruleFiles) {
      const schema = schemas.get(f) as Json;
      defined.add(schema['x-shape']);
      for (const d of Object.values<Json>(schema.$defs)) if (d['x-shape']) defined.add(d['x-shape']);
    }
    const newShapes = Object.keys(SHAPES).filter((n) => !oldShapes.has(n));
    expect(newShapes.length).toBeGreaterThan(40);
    for (const n of newShapes) {
      expect(FIELDS[n as keyof typeof SHAPES], `${n} has a field table`).toBeDefined();
      expect(defined.has(n), `${n} is defined in a ruleset schema file`).toBe(true);
    }
  });

  it('enum values in the schema files match the validator', () => {
    const rules = schemas.get('rules.schema.json') as Json;
    expect(rules.properties.kind.enum).toEqual([...RULES_KINDS]);
    expect(rules.$defs.objectEntry.properties.buildable.enum).toEqual([...BUILDABLE_VALUES]);
    expect(rules.$defs.geometry.properties.shape.enum).toEqual([...GEOMETRY_SHAPES]);
    expect(rules.$defs.weaponSetWeapon.properties.slot.enum).toEqual([...WEAPON_SLOT_NAMES]);
    expect(rules.$defs.locomotorSet.properties.set.enum).toEqual([...LOCOMOTOR_SET_NAMES]);
    expect(rules.$defs.weaponEntry.properties.autoReload.enum).toEqual([...AUTO_RELOAD_VALUES]);
    expect(rules.$defs.weaponEntry.properties.preAttackType.enum).toEqual([...PRE_ATTACK_TYPES]);
    expect(rules.$defs.upgradeEntry.properties.type.enum).toEqual([...UPGRADE_TYPE_VALUES]);
    expect(rules.$defs.locomotorEntry.properties.groupMovementPriority.enum).toEqual([...GROUP_PRIORITY_VALUES]);
    expect((schemas.get('skin-unmapped.schema.json') as Json).$defs.skinUnmappedEntry.properties.kind.enum).toEqual([...RULES_KINDS_V3]);
    expect((schemas.get('provenance.schema.json') as Json).$defs.provenanceEntry.properties.kind.enum).toEqual([...RULES_KINDS_V3]);
    expect((schemas.get('rules-report.schema.json') as Json).$defs.unresolvedRef.properties.kind.enum).toEqual([...RULES_KINDS_V3]);
  });

  it('the rules-v2 schema carries the schema-2 literal, the crates kind and the tagged creation list steps', () => {
    const v2 = schemas.get('rules-v2.schema.json') as Json;
    expect(v2.properties.schema.const).toBe('gen.rules/2');
    expect(v2.properties.kind.enum).toEqual([...RULES_KINDS_V2]);
    expect(v2.$defs.objectCreationListEntryV2.properties.steps.items.oneOf.map((r: Json) => r.$ref)).toEqual([
      '#/$defs/oclCreateObjectStep', '#/$defs/oclFireWeaponStep', '#/$defs/oclApplyRandomForceStep', '#/$defs/oclAttackStep',
    ]);
    expect(v2.$defs.oclAttackStep.properties.kind.const).toBe('attack');
  });

  it('the rules schema binds each kind to its entry shape', () => {
    const rules = schemas.get('rules.schema.json') as Json;
    expect(rules.allOf.length).toBe(RULES_KINDS.length);
    for (const kind of RULES_KINDS) {
      const branch = rules.allOf.find((a: Json) => a.if.properties.kind.const === kind);
      expect(branch.then.properties.entries.items.$ref, kind).toBe(`#/$defs/${ENTRY_SHAPE[kind]}`);
    }
  });
});

describe('sim-components.schema.json is rendered from the component config descriptors', () => {
  it('on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)', () => {
    const rendered = renderSimComponentsSchema();
    if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL('sim-components.schema.json', dir), rendered);
    expect(JSON.parse(readFileSync(new URL('sim-components.schema.json', dir), 'utf8'))).toEqual(JSON.parse(rendered));
  });

  it('has one definition per M4 component type, each an exact object', () => {
    const schema = schemas.get('sim-components.schema.json') as Json;
    expect(Object.keys(schema.$defs).sort()).toEqual([...SIM_COMPONENT_TYPES].sort());
    for (const type of SIM_COMPONENT_TYPES) {
      const def = schema.$defs[type] as Json;
      expect(def.additionalProperties, type).toBe(false);
      const d = COMPONENT_CONFIG_DESCRIPTORS[type] as { props: object; optional?: readonly string[] }; // a key a descriptor lists as optional (FI-6a-9: ai.jet fieldLanding) is not required
      expect([...def.required].sort(), type).toEqual(Object.keys(d.props).filter((k) => !(d.optional ?? []).includes(k)).sort());
    }
    expect(schema.$defs['ai.basic'].properties.turrets.items.properties.turnRateDegPerSec).toEqual({ type: 'number' });
  });
});

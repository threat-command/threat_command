import { buildVfs } from '@threat-command/formats';
import { bigSource } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { iniDirectoryOrder } from '../../src/ini/iniFiles';
import { buildObjectIndex, loadObjectIndex } from '../../src/ini/objects';
import { ini } from '../helpers/ini';

const DEFAULTS = `
Object DefaultThingTemplate
  Side = Civilian
  EditorSorting = NONE
  KindOf = PRELOAD
End
`;

const OBJECTS = `
Object A
  EditorSorting = VEHICLE
  Draw = W3DModelDraw ModuleTag_01
    DefaultConditionState
      Model = AModel
    End
  End
  Draw = W3DModelDraw ModuleTag_02
    DefaultConditionState
      Model = AGunner
    End
  End
End

Object Plain
  Side = America
End

ObjectReskin B A
  EditorSorting = INFANTRY
End

ObjectReskin C A
  Draw = W3DModelDraw ModuleTag_09
    DefaultConditionState
      Model = CModel
    End
  End
End
`;

const names = (blocksOf: readonly { args: readonly string[] }[]): string[] => blocksOf.map((b) => b.args[1] ?? '');

describe('buildObjectIndex', () => {
  const index = buildObjectIndex([ini(DEFAULTS, 'Default/Object.ini'), ini(OBJECTS, 'Object/Test.ini')]);
  const get = (n: string) => index.get(n)!;

  it('indexes objects and reskins in order, with the default template kept apart', () => {
    expect(index.defaultThing?.name).toBe('DefaultThingTemplate');
    expect(index.things.map((t) => [t.name, t.isReskin, t.parent])).toEqual([
      ['A', false, undefined],
      ['Plain', false, undefined],
      ['B', true, 'A'],
      ['C', true, 'A'],
    ]);
    expect(index.diagnostics).toEqual([]);
    expect(get('plain').file).toBe('Object/Test.ini'); // lookup is case-insensitive
  });

  it('an object without Side gets the default template Side (Civilian); an own Side overrides it', () => {
    expect(index.fieldsOf(get('A')).get('side')?.values).toEqual(['Civilian']);
    expect(index.fieldsOf(get('Plain')).get('side')?.values).toEqual(['America']);
    expect(index.fieldsOf(get('Plain')).get('kindof')?.values).toEqual(['PRELOAD']);
  });

  it('a reskin with no Draw keeps its parent draws, and its parent fields unless it overrides them', () => {
    const b = get('B');
    expect(index.drawBlocks(b).map((d) => d.args[1])).toEqual(['ModuleTag_01', 'ModuleTag_02']);
    expect(index.fieldsOf(b).get('side')?.values).toEqual(['Civilian']);
    expect(index.fieldsOf(b).get('editorsorting')?.values).toEqual(['INFANTRY']); // own value beats the parent's VEHICLE
    expect(index.fieldsOf(get('A')).get('editorsorting')?.values).toEqual(['VEHICLE']);
  });

  it('a reskin with its own Draw replaces ALL of the parent draws', () => {
    const c = get('C');
    expect(index.drawBlocks(c).map((d) => d.args[1])).toEqual(['ModuleTag_09']);
    expect(index.drawBlocks(get('A'))).toHaveLength(2); // the parent is untouched
  });

  it('an object with no Draw of its own gets the default template draws (none in stock)', () => {
    expect(index.drawBlocks(get('Plain'))).toEqual([]);
    const withDefaultDraw = buildObjectIndex([
      ini('Object DefaultThingTemplate\n Draw = W3DModelDraw Tag_D\n End\nEnd\nObject X\nEnd\nObject Y\n Draw = W3DModelDraw Tag_Y\n End\nEnd\n'),
    ]);
    expect(names(withDefaultDraw.drawBlocks(withDefaultDraw.get('X')!))).toEqual(['Tag_D']);
    expect(names(withDefaultDraw.drawBlocks(withDefaultDraw.get('Y')!))).toEqual(['Tag_Y']);
  });

  it('GEN-A4: a reskin before its parent is an error diagnostic, and a missing parent too', () => {
    const early = buildObjectIndex([ini('ObjectReskin Child Parent\nEnd\nObject Parent\nEnd\n', 'o.ini')]);
    expect(early.diagnostics.map((d) => [d.code, d.severity, d.line])).toEqual([['reskin-order', 'error', 1]]);
    expect(early.diagnostics[0]!.message).toContain('defined later');
    const missing = buildObjectIndex([ini('ObjectReskin Child Nobody\nEnd\n', 'o.ini')]);
    expect(missing.diagnostics.map((d) => d.code)).toEqual(['reskin-order']);
    expect(missing.diagnostics[0]!.message).toContain('not defined');
    // A reskin that follows its parent in a LATER FILE is fine.
    const crossFile = buildObjectIndex([ini('Object Parent\nEnd\n', 'a.ini'), ini('ObjectReskin Child Parent\nEnd\n', 'b.ini')]);
    expect(crossFile.diagnostics).toEqual([]);
  });

  it('a duplicate object name warns (duplicate-object); the later definition replaces the earlier', () => {
    const dup = buildObjectIndex([ini('Object A\n Side = USA\nEnd\nObject a\n Side = China\nEnd\n', 'o.ini')]);
    expect(dup.diagnostics.map((d) => [d.code, d.severity, d.line])).toEqual([['duplicate-object', 'warning', 4]]);
    expect(dup.things).toHaveLength(1);
    expect(dup.fieldsOf(dup.get('A')!).get('side')?.values).toEqual(['China']);
  });

  it('chained reskins resolve through every parent', () => {
    const chain = buildObjectIndex([ini('Object Base\n Side = GLA\n Draw = W3DModelDraw T1\n End\nEnd\nObjectReskin Mid Base\n Value = 1\nEnd\nObjectReskin Top Mid\n Value = 2\nEnd\n')]);
    const top = chain.get('Top')!;
    expect(chain.fieldsOf(top).get('side')?.values).toEqual(['GLA']);
    expect(chain.fieldsOf(top).get('value')?.values).toEqual(['2']);
    expect(chain.fieldsOf(chain.get('Mid')!).get('value')?.values).toEqual(['1']);
    expect(names(chain.drawBlocks(top))).toEqual(['T1']);
  });

  it('a reskin cycle is reported, not an infinite loop', () => {
    const cyc = buildObjectIndex([ini('ObjectReskin P Q\nEnd\nObjectReskin Q P\nEnd\n')]);
    cyc.fieldsOf(cyc.get('P')!);
    expect(cyc.diagnostics.map((d) => d.code)).toContain('reskin-cycle');
  });

  it('carries INI parse diagnostics through', () => {
    const idx = buildObjectIndex([ini('Object A\nEnd\n'), { file: 'bad.ini', blocks: [], diagnostics: [{ file: 'bad.ini', line: 7, severity: 'error', code: 'unterminated-block', message: 'm' }] }]);
    expect(idx.diagnostics).toEqual([{ severity: 'error', code: 'unterminated-block', message: 'm', file: 'bad.ini', line: 7 }]);
  });
});

describe('loadObjectIndex / load order', () => {
  const archives = async () =>
    buildVfs([
      {
        name: 'INIZH.big',
        source: bigSource({
          'Data\\INI\\Default\\Object.ini': DEFAULTS,
          'Data\\INI\\Object\\ZZLast.ini': 'Object FromLast\nEnd\n',
          'Data\\INI\\Object\\aaFirst.ini': 'Object FromFirst\nEnd\n',
          'Data\\INI\\Object\\Sub\\Deep.ini': 'ObjectReskin FromDeep FromFirst\nEnd\n',
          'Data\\INI\\Object\\notes.txt': 'not ini',
        }),
      },
    ]);

  it('INI::loadDirectory order: top-level files sorted, then subdirectories', async () => {
    const vfs = await archives();
    expect(iniDirectoryOrder(vfs, 'data/ini/object/')).toEqual([
      'data/ini/object/aafirst.ini',
      'data/ini/object/zzlast.ini',
      'data/ini/object/sub/deep.ini',
    ]);
  });

  it('loads Default/Object.ini first, then the directory, so reskins in subfolders see their parents', async () => {
    const index = await loadObjectIndex(await archives());
    expect(index.defaultThing?.name).toBe('DefaultThingTemplate');
    expect(index.things.map((t) => t.name)).toEqual(['FromFirst', 'FromLast', 'FromDeep']);
    expect(index.diagnostics).toEqual([]);
    expect(index.things[0]!.file).toBe('Data/INI/Object/aaFirst.ini'); // diagnostics name the original-case path
  });
});

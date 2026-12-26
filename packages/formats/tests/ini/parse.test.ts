import { describe, expect, it } from 'vitest';
import { parseIni } from '../../src/ini/parse';
import type { IniBlock, IniEntry } from '../../src/ini/parse';
import { blocks, field, fields } from '../../src/ini/query';
import { ZERO_HOUR_INI_SYNTAX } from '../../src/ini/syntax';

// Hand-written, in the shape of a stock Object block (CRLF line ends like the real files).
const OBJECT = [
  '; header comment', // 1
  'Object AmericaTankCrusader', // 2
  '  Side = America', // 3
  '  Draw = W3DTankDraw ModuleTag_01', // 4
  '    DefaultConditionState', // 5
  '      Model = AVLeopard', // 6
  '    END', // 7
  '    ConditionState = REALLYDAMAGED', // 8
  '      Model = AVLeopard_D', // 9
  '    End', // 10
  '    AliasConditionState = RUBBLE', // 11
  '    ConditionState = DYING', // 12
  '      Model = None', // 13
  '    End', // 14
  '  End', // 15
  '  WeaponSet', // 16
  '    Conditions = None', // 17
  '    Weapon = PRIMARY CrusaderTankGun ; trailing comment', // 18
  '  End', // 19
  '  Behavior = TurretAI ModuleTag_05', // 20
  '    Turret', // 21
  '      TurretTurnRate = 60', // 22
  '    End', // 23
  '  End', // 24
  'END', // 25
  '', // 26
].join('\r\n');

const entryShape = (e: IniEntry): unknown =>
  e.kind === 'field' ? ['field', e.key, [...e.values], e.line] : ['block', e.type, [...e.args], e.line, e.endLine];

describe('parseIni nesting', () => {
  const doc = parseIni(OBJECT, 'Object/Test.ini');

  it('produces no diagnostics and one top-level block with the right span', () => {
    expect(doc.diagnostics).toEqual([]);
    expect(doc.blocks).toHaveLength(1);
    const obj = doc.blocks[0]!;
    expect(obj.type).toBe('Object');
    expect(obj.args).toEqual(['AmericaTankCrusader']);
    expect(obj.line).toBe(2);
    expect(obj.endLine).toBe(25);
  });

  it('keeps fields and blocks interleaved in file order (the alias sits between the two states)', () => {
    const draw = blocks(doc.blocks[0]!, 'Draw')[0]!;
    expect(draw.args).toEqual(['W3DTankDraw', 'ModuleTag_01']);
    expect(draw.entries.map(entryShape)).toEqual([
      ['block', 'DefaultConditionState', [], 5, 7],
      ['block', 'ConditionState', ['REALLYDAMAGED'], 8, 10],
      ['field', 'AliasConditionState', ['RUBBLE'], 11],
      ['block', 'ConditionState', ['DYING'], 12, 14],
    ]);
  });

  it('opens a block for every bare single-token line, including a Turret inside a Behavior', () => {
    const obj = doc.blocks[0]!;
    expect(obj.entries.map(entryShape)).toEqual([
      ['field', 'Side', ['America'], 3],
      ['block', 'Draw', ['W3DTankDraw', 'ModuleTag_01'], 4, 15],
      ['block', 'WeaponSet', [], 16, 19],
      ['block', 'Behavior', ['TurretAI', 'ModuleTag_05'], 20, 24],
    ]);
    const turret = blocks(blocks(obj, 'Behavior')[0]!, 'Turret')[0]!;
    expect([turret.line, turret.endLine]).toEqual([21, 23]);
    expect(field(turret, 'TurretTurnRate')?.values).toEqual(['60']);
  });

  it('records field values and line numbers, ignoring trailing comments', () => {
    const ws = blocks(doc.blocks[0]!, 'WeaponSet')[0]!;
    expect(field(ws, 'weapon')?.values).toEqual(['PRIMARY', 'CrusaderTankGun']);
    expect(field(ws, 'weapon')?.line).toBe(18);
  });

  it('closes blocks on End in any case', () => {
    // END (line 7), End (10) and END (25) all closed something: the tree balanced with no diagnostics.
    const draw = blocks(doc.blocks[0]!, 'Draw')[0]!;
    expect(blocks(draw, 'DefaultConditionState')[0]!.endLine).toBe(7);
  });

  it('parses several top-level blocks in one file', () => {
    const d = parseIni('Armor A\r\n Armor = X 1\r\nEnd\r\nWeapon B\r\n Name = n\r\nEnd', 'x.ini');
    expect(d.diagnostics).toEqual([]);
    expect(d.blocks.map((b) => [b.type, b.args[0], b.line, b.endLine])).toEqual([
      ['Armor', 'A', 1, 3],
      ['Weapon', 'B', 4, 6],
    ]);
    // "Armor = X 1" inside the Armor block is a field (two+ tokens, first token is not an opener).
    expect(d.blocks[0]!.entries.map(entryShape)).toEqual([['field', 'Armor', ['X', '1'], 2]]);
  });
});

describe('parseIni diagnostics', () => {
  it('reports an unterminated block as an error naming its start line, and still returns the tree', () => {
    const d = parseIni('Object Foo\n  Draw = W3DModelDraw Tag\n    Model = X\n', 'Object/Bad.ini');
    const errs = d.diagnostics.filter((x) => x.severity === 'error');
    expect(errs.map((e) => [e.code, e.line, e.file])).toEqual([
      ['unterminated-block', 2, 'Object/Bad.ini'],
      ['unterminated-block', 1, 'Object/Bad.ini'],
    ]);
    expect(errs[0]!.message).toContain('Draw W3DModelDraw Tag');
    expect(errs[0]!.message).toContain('line 2');
    expect(d.blocks).toHaveLength(1);
    expect(d.blocks[0]!.entries).toHaveLength(1);
  });

  it('warns on a stray End and on an unknown top-level type, without stopping', () => {
    const d = parseIni('End\nFrobnicate X\nEnd\n', 'x.ini');
    expect(d.diagnostics.map((x) => [x.code, x.severity, x.line])).toEqual([
      ['stray-end', 'warning', 1],
      ['unknown-block-type', 'warning', 2],
    ]);
    expect(d.blocks).toHaveLength(1);
  });

  it('honours a caller-supplied syntax (a single-token field exception)', () => {
    const syntax = { ...ZERO_HOUR_INI_SYNTAX, singleTokenFields: new Set(['flagonly']) };
    const d = parseIni('Object A\n  FlagOnly\n  Draw = W3DModelDraw T\n  End\nEnd\n', 'x.ini', syntax);
    expect(d.diagnostics).toEqual([]);
    const obj = d.blocks[0]! as IniBlock;
    expect(obj.entries.map(entryShape)).toEqual([
      ['field', 'FlagOnly', [], 2],
      ['block', 'Draw', ['W3DModelDraw', 'T'], 3, 4],
    ]);
  });

  it('counts lines on "\\n" only: a lone CR is whitespace, not a line break', () => {
    const d = parseIni('Object A\r  Side = USA\rEnd\nObject B\nEnd\n', 'x.ini');
    // The first physical line holds "Object A  Side = USA End"; the opener swallows the rest as args.
    expect(d.blocks[0]!.args).toEqual(['A', 'Side', 'USA', 'End']);
    expect(d.blocks[0]!.line).toBe(1);
  });
});

describe('query helpers', () => {
  const block = parseIni('Object X\n a = 1\n A = 2\n b = 3\n Draw = D T\n End\n Draw = E U\n End\nEnd', 'q.ini').blocks[0]!;

  it('fields: case-insensitive, document order, fields only', () => {
    expect(fields(block, 'a').map((f) => f.values[0])).toEqual(['1', '2']);
    expect(fields(block, 'A').map((f) => f.values[0])).toEqual(['1', '2']); // an upper-case query finds lower-case keys too
    expect(fields(block, 'draw')).toEqual([]);
  });
  it('field: the last occurrence wins', () => {
    expect(field(block, 'A')?.values).toEqual(['2']);
    expect(field(block, 'missing')).toBeUndefined();
  });
  it('blocks: direct children by type, case-insensitive', () => {
    expect(blocks(block, 'DRAW').map((b) => b.args[0])).toEqual(['D', 'E']);
    expect(blocks(block, 'a')).toEqual([]);
  });
});

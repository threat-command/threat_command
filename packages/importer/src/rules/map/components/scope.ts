// What every component mapper works on: one module block, read through a cursor so the property ledger sees each
// line, and finished with `finish()` which hands back whatever no mapper took, verbatim (plan section 9.2).
// Nested blocks a mapper opens with `block()` (a `Turret` inside an AI module) are tracked, so their leftover lines
// stay in the module's `unmapped` under their own header and nothing is lost.
import type { IniField } from '@threat-command/formats';
import type { UnmappedEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryKind, MapContext } from '../../contracts';
import { DEATH_TYPES, OBJECT_STATUS, VETERANCY_LEVELS } from '../names';
import type { NameTable } from '../names';
import { Reader, engineName, flagNames, report } from '../reader';
import type { Where } from '../reader';
import { softRef } from '../refs';
import { isNone } from '../tokens';

export class Scope {
  readonly r: Reader;
  private readonly claimed: BlockCursor[] = [];

  /**
   * `models` lists the default-state model names of the object the module belongs to (lower case, draw-module order); the
   * Milestone 5 dock and container mappers read bones from them. Lazy, so objects without such modules never parse a Draw.
   */
  constructor(
    readonly cur: BlockCursor, readonly ctx: MapContext, readonly w: Where, readonly models: () => readonly string[] = () => [],
    /** The models of the object's draw modules for a set of model conditions (garrison fire points per damage state); lazy like `models`. */
    readonly stateModels: (conditions: readonly string[]) => readonly string[] = () => [],
  ) {
    this.r = new Reader(cur, ctx, w);
  }

  /** Child blocks of this type; their leftovers are collected by `finish`. */
  block(type: string): BlockCursor[] {
    const blocks = this.cur.blocks(type);
    this.claimed.push(...blocks);
    return blocks;
  }

  /** The leftover entries of the module: unclaimed lines and blocks in source order, then claimed blocks' leftovers. */
  finish(): UnmappedEntryV0[] {
    const out = this.cur.rest(() => 'rules').rules;
    for (const b of this.claimed) {
      const left = b.rest(() => 'rules').rules;
      if (left.length > 0) out.push({ block: b.header.join(' '), entries: left });
    }
    return out;
  }

  /** Every token of every line with this key, in order (`FX a b` lines add up). */
  tokens(key: string): string[] {
    return this.cur.takeAll(key).flatMap((f) => f.values);
  }

  /** An FX list name: `zh.<name>`, or null for `None` or no line. FX lists are not a ruleset kind, so the name is not checked. */
  fx(key: string): string | null {
    const f = this.cur.take(key);
    const t = f?.values[0];
    return t === undefined || isNone(t) ? null : `zh.${t}`;
  }

  fxNames(tokens: readonly string[]): string[] {
    return tokens.filter((t) => !isNone(t)).map((t) => `zh.${t}`);
  }

  /** An object creation list reference; a dead name (EA: "could be null, this is OK") is dropped with a warning. */
  ocl(token: string | undefined, field: string): string | null {
    return this.soft('objectCreationList', token, field);
  }

  /** `OCL xxx` as a single-valued key. */
  oclKey(key: string): string | null {
    return this.ocl(this.cur.take(key)?.values[0], key);
  }

  weaponRef(token: string | undefined, field: string): string | null {
    return this.soft('weapon', token, field);
  }

  /**
   * A reference EA tolerates being null (findXxx returns NULL): a name that exists gives `zh.<name>`, a name that
   * matches only by case gives the defined spelling, and a dead name warns (`dead-ref`) and gives null. It is not
   * recorded as an unresolved reference, because the game does not treat it as an error either.
   */
  soft(kind: EntryKind, token: string | undefined, field: string): string | null {
    return softRef(kind, token, this.ctx, this.w, field);
  }

  /** A `DieMuxData` filter (DeathTypes, VeterancyLevels, ExemptStatus, RequiredStatus). */
  dieFilter(): {
    deathTypes: string[]; veterancyLevels: ('regular' | 'veteran' | 'elite' | 'heroic')[]; exemptStatus: string[]; requiredStatus: string[];
  } {
    const deathTypes = this.allFlags('DeathTypes', DEATH_TYPES);
    const veterancyLevels = this.allFlags('VeterancyLevels', VETERANCY_LEVELS) as ('regular' | 'veteran' | 'elite' | 'heroic')[];
    const status = (key: string): string[] => flagNames(OBJECT_STATUS, this.cur.takeAll(key), [], this.ctx, this.w, key).filter((n) => n !== 'none');
    return { deathTypes, veterancyLevels, exemptStatus: status('ExemptStatus'), requiredStatus: status('RequiredStatus') };
  }

  /**
   * `parseDeathTypeFlags` / `parseVeterancyLevelFlags`: every line starts from ALL; `ALL`, `NONE`, `+X` and `-X` apply
   * in order; a plain name makes EA throw (reported). The last line is the one that counts.
   */
  allFlags(key: string, table: NameTable): string[] {
    const f = this.cur.take(key);
    if (!f) return [...table.engineNames];
    return applyAllFlags(table, f, this.ctx, this.w);
  }
}

export function applyAllFlags(table: NameTable, f: IniField, ctx: MapContext, w: Where): string[] {
  let cur = new Set<string>(table.engineNames);
  for (const tok of f.values) {
    const up = tok.toUpperCase();
    if (up === 'ALL') { cur = new Set(table.engineNames); continue; }
    if (up === 'NONE') { cur = new Set(); continue; }
    if (tok.startsWith('+') || tok.startsWith('-')) {
      const e = engineName(table, tok.slice(1), ctx, w, f.key);
      if (e !== undefined) { if (tok.startsWith('+')) cur.add(e); else cur.delete(e); }
      continue;
    }
    report(ctx, w, 'error', 'bad-flag-list', `${f.key}: "${tok}" is not ALL, NONE, +X or -X`);
  }
  return table.engineNames.filter((n) => cur.has(n));
}

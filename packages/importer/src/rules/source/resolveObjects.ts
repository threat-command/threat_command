// Object and ObjectReskin resolution: a replay of ThingFactory::parseObjectDefinition and ThingTemplate's
// field table (plan section 3.2; ThingFactory.cpp:372, ThingTemplate.cpp:113-850). Each block is replayed as
// a small state machine over its entries in file order, starting from a copy of the default template (or
// of the reskin parent), so every "as parsed so far" rule (KindOf, IsTrainable at the time a module is
// added) sees exactly what the game sees.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type { ModuleLookup, ModuleMapRow, ModuleSlot, ResolvedEntry, Sourced } from '../contracts';
import type { DiagnosticSink, SupersededSet } from './collector';
import { foldBitFlags, mergeField } from './mergeRules';
import {
  clearAiModules, clearCopiedModules, copyModules, inModuleOrder, removeModuleByTag, toResolvedModule,
} from './moduleOps';
import type { ModuleMode, ModuleState, TemplateView } from './moduleOps';

export const DEFAULT_THING_NAME = 'DefaultThingTemplate';

const STORE = 'object';

/** Top-level keys of `s_objectReskinFieldParseTable`: the only ones an ObjectReskin may set. */
const RESKIN_FIELDS: ReadonlySet<string> = new Set([
  'draw', 'geometry', 'geometrymajorradius', 'geometryminorradius', 'geometryheight', 'geometryissmall',
  'fencewidth', 'fencexoffset', 'maxsimultaneousoftype', 'maxsimultaneouslinkkey',
]);

const MODULE_BLOCKS: Readonly<Record<string, ModuleSlot>> = {
  behavior: 'behavior', body: 'body', draw: 'draw', clientupdate: 'clientUpdate',
};

/** Nested blocks of an object that are not modules, and how a new one combines with the existing ones. */
type SetBlockRule = 'append' | 'replace' | 'weaponSet' | 'armorSet';
const SET_BLOCKS: Readonly<Record<string, SetBlockRule>> = {
  weaponset: 'weaponSet',
  armorset: 'armorSet',
  prerequisites: 'append',
  unitspecificsounds: 'replace', // parsePerUnitSounds clears the map first
  unitspecificfx: 'replace', // parsePerUnitFX clears the map first
};

export interface ObjectBlock {
  name: string;
  /** the parent of an ObjectReskin, as written */
  reskinOf: string | null;
  block: IniBlock;
  file: string;
}

interface ObjectState {
  fields: Sourced<IniField>[];
  blocks: Sourced<IniBlock>[];
  modules: ModuleState[];
  /** WeaponSet / ArmorSet blocks present are copies, the next own one clears them */
  weaponsCopied: boolean;
  armorCopied: boolean;
}

interface Resolved {
  entry: ResolvedEntry;
  state: ObjectState;
}

const lower = (s: string): string => s.toLowerCase();

function copyState(base: ObjectState): ObjectState {
  return {
    fields: [...base.fields],
    blocks: [...base.blocks],
    modules: copyModules(base.modules),
    weaponsCopied: true,
    armorCopied: true,
  };
}

export class ObjectStore {
  private readonly byName = new Map<string, Resolved>();
  private readonly byLower = new Map<string, Resolved>();

  constructor(
    private readonly lookup: ModuleLookup,
    private readonly sink: DiagnosticSink,
    private readonly superseded: SupersededSet,
  ) {}

  /** Resolves one Object / ObjectReskin block (blocks must arrive in load order). */
  define(input: ObjectBlock): void {
    const { name, reskinOf, block, file } = input;
    const where = { file, line: block.line };

    let base: Resolved | undefined;
    let copiedFrom: string | null;
    if (reskinOf !== null) {
      base = this.find(reskinOf, where);
      copiedFrom = reskinOf;
      if (!base) {
        this.sink.error('reskin-order', `ObjectReskin ${name}: parent ${reskinOf} is not defined before it`, file, block.line);
      }
    } else {
      base = name === DEFAULT_THING_NAME ? undefined : this.byName.get(DEFAULT_THING_NAME);
      copiedFrom = base ? DEFAULT_THING_NAME : null;
    }

    const state: ObjectState = base ? copyState(base.state) : { fields: [], blocks: [], modules: [], weaponsCopied: false, armorCopied: false };
    new Replay(this.lookup, this.sink, this.superseded, state, input).run();

    const previous = this.byName.get(name);
    if (previous) {
      this.sink.warning('duplicate-object', `${name} is defined again (first at ${previous.entry.source.file}:${previous.entry.source.line}); the later definition replaces it`, file, block.line);
      this.supersedeAll(previous);
    }
    const entry: ResolvedEntry = {
      kind: 'object',
      name,
      source: { file, line: block.line, endLine: block.endLine },
      copiedFrom,
      redefinedAt: previous ? [...previous.entry.redefinedAt, { file, line: block.line }] : [],
      builtin: false,
      fields: state.fields,
      blocks: state.blocks,
      modules: inModuleOrder(state.modules).map(toResolvedModule),
    };
    const resolved: Resolved = { entry, state };
    this.byName.set(name, resolved);
    this.byLower.set(lower(name), resolved);
  }

  /** Every object and reskin except the default template, in definition order. */
  entries(): ResolvedEntry[] {
    return [...this.byName.values()].filter((r) => r.entry.name !== DEFAULT_THING_NAME).map((r) => r.entry);
  }

  private find(name: string, where: { file: string; line: number }): Resolved | undefined {
    const exact = this.byName.get(name);
    if (exact) return exact;
    const fuzzy = this.byLower.get(lower(name));
    if (fuzzy) this.sink.warning('ref-case', `${name} matches ${fuzzy.entry.name} only case-insensitively`, where.file, where.line);
    return fuzzy;
  }

  private supersedeAll(r: Resolved): void {
    for (const f of r.state.fields) this.superseded.sourcedField(f, STORE);
    for (const b of r.state.blocks) this.superseded.sourcedBlock(b, STORE);
    for (const m of r.state.modules) this.superseded.sourcedBlock(m.block, STORE);
  }
}

/** One pass over one block's entries. */
class Replay {
  private replacedType: string | null = null;
  private replacedTag: string | null = null;

  constructor(
    private readonly lookup: ModuleLookup,
    private readonly sink: DiagnosticSink,
    private readonly superseded: SupersededSet,
    private readonly st: ObjectState,
    private readonly input: ObjectBlock,
  ) {}

  run(): void {
    this.entries(this.input.block.entries, 'normal');
  }

  private get reskin(): boolean {
    return this.input.reskinOf !== null;
  }

  private entries(entries: readonly IniEntry[], mode: ModuleMode): void {
    for (const e of entries) {
      if (e.kind === 'field') this.field(e);
      else this.nested(e, mode);
    }
  }

  private dropField = (f: Sourced<IniField>): void => this.superseded.sourcedField(f, STORE);
  private dropBlock = (b: Sourced<IniBlock>): void => this.superseded.sourcedBlock(b, STORE);
  private dropModule = (m: ModuleState): void => this.superseded.sourcedBlock(m.block, STORE);

  private view(): TemplateView {
    const kindLines = this.st.fields.filter((f) => lower(f.node.key) === 'kindof').map((f) => f.node.values);
    const trainable = this.st.fields.filter((f) => lower(f.node.key) === 'istrainable').at(-1);
    return { kindOf: foldBitFlags(kindLines), trainable: /^(yes|true|1)$/i.test(trainable?.node.values[0] ?? '') };
  }

  // ── fields ──────────────────────────────────────────────────────────────────

  private field(f: IniField): void {
    const { file } = this.input;
    const key = lower(f.key);
    if (this.reskin && !RESKIN_FIELDS.has(key)) {
      this.sink.warning('reskin-field-ignored', `ObjectReskin ${this.input.name}: ${f.key} is not in the reskin field table and is ignored`, file, f.line);
      this.superseded.field(file, f, STORE);
      return;
    }
    if (key === 'removemodule') {
      this.removeModule(f);
      return;
    }
    if (key === 'locomotor') this.checkLocomotor(f);
    mergeField('object', this.st.fields, { node: f, file }, this.dropField);
  }

  /** AIUpdateModuleData::parseLocomotorSet: needs an AI module, and each set may be given once. */
  private checkLocomotor(f: IniField): void {
    const { file } = this.input;
    if (!this.st.modules.some((m) => m.isAi)) {
      this.sink.error('locomotor-without-ai', `${this.input.name}: Locomotor before any AI module`, file, f.line);
      return;
    }
    const set = lower(f.values[0] ?? '');
    const earlier = this.st.fields.find((x) => lower(x.node.key) === 'locomotor' && lower(x.node.values[0] ?? '') === set);
    if (earlier && earlier.node.values.slice(1).some((v) => lower(v) !== 'none')) {
      this.sink.error('locomotor-set-redefined', `${this.input.name}: Locomotor set ${f.values[0] ?? ''} given again (first at line ${earlier.node.line})`, file, f.line);
    }
  }

  // ── nested blocks ───────────────────────────────────────────────────────────

  private nested(b: IniBlock, mode: ModuleMode): void {
    const { file } = this.input;
    const type = lower(b.type);
    const slot = MODULE_BLOCKS[type];
    if (this.reskin && type !== 'draw') {
      this.sink.warning('reskin-field-ignored', `ObjectReskin ${this.input.name}: ${b.type} is not in the reskin field table and is ignored`, file, b.line);
      this.superseded.block(file, b, STORE);
      return;
    }
    if (slot) {
      this.addModule(slot, b, mode);
      return;
    }
    switch (type) {
      case 'inheritablemodule':
        return this.wrapper(b, mode, 'inheritable');
      case 'overrideablebylikekind':
        return this.wrapper(b, mode, 'overrideable');
      case 'addmodule':
        return this.wrapper(b, mode, 'add');
      case 'replacemodule':
        return this.replaceModule(b, mode);
    }
    const rule = SET_BLOCKS[type];
    if (!rule) {
      this.sink.warning('unknown-block', `${this.input.name}: nested block ${b.type} is not part of the object field table`, file, b.line);
    }
    const sourced: Sourced<IniBlock> = { node: b, file };
    if (rule === 'weaponSet' && this.st.weaponsCopied) {
      this.st.weaponsCopied = false;
      this.clearBlocks('weaponset');
    } else if (rule === 'armorSet' && this.st.armorCopied) {
      this.st.armorCopied = false;
      this.clearBlocks('armorset');
    } else if (rule === 'replace') {
      this.clearBlocks(type);
    }
    this.st.blocks.push(sourced);
  }

  private clearBlocks(type: string): void {
    for (let i = this.st.blocks.length - 1; i >= 0; i--) {
      const existing = this.st.blocks[i]!;
      if (lower(existing.node.type) !== type) continue;
      this.st.blocks.splice(i, 1);
      this.dropBlock(existing);
    }
  }

  // ── modules ─────────────────────────────────────────────────────────────────

  private wrapper(b: IniBlock, outer: ModuleMode, mode: ModuleMode): void {
    if (outer !== 'normal') {
      this.sink.error('module-wrapper-nested', `${this.input.name}: ${b.type} inside another module wrapper`, this.input.file, b.line);
      return;
    }
    this.entries(b.entries, mode);
  }

  private removeModule(f: IniField): void {
    const tag = f.values[0] ?? '';
    const removed = removeModuleByTag(this.st.modules, tag);
    if (!removed) {
      this.sink.error('remove-module-missing', `${this.input.name}: RemoveModule ${tag} names no module`, this.input.file, f.line);
      return;
    }
    this.dropModule(removed);
  }

  private replaceModule(b: IniBlock, outer: ModuleMode): void {
    const { file } = this.input;
    if (outer !== 'normal') {
      this.sink.error('module-wrapper-nested', `${this.input.name}: ReplaceModule inside another module wrapper`, file, b.line);
      return;
    }
    const tag = b.args[0] ?? '';
    const removed = removeModuleByTag(this.st.modules, tag);
    if (!removed) {
      this.sink.error('replace-module-missing', `${this.input.name}: ReplaceModule ${tag} names no module`, file, b.line);
      return;
    }
    this.dropModule(removed);
    this.replacedType = removed.zh;
    this.replacedTag = tag;
    this.entries(b.entries, 'replace');
    this.replacedType = null;
    this.replacedTag = null;
  }

  private addModule(slot: ModuleSlot, b: IniBlock, mode: ModuleMode): void {
    const { file } = this.input;
    const zh = b.args[0];
    const tag = b.args[1];
    if (zh === undefined || tag === undefined) {
      this.sink.error('module-without-tag', `${this.input.name}: ${b.type} needs a type and a tag`, file, b.line);
      this.superseded.block(file, b, STORE);
      return;
    }
    const row: ModuleMapRow | undefined = this.lookup(zh);
    if (!row) {
      this.sink.error('module-without-row', `${this.input.name}: module type ${zh} has no row in the module map`, file, b.line);
    } else if ((slot === 'body') !== row.interfaces.includes('body')) {
      this.sink.error('module-slot-mismatch', `${this.input.name}: ${zh} is ${row.interfaces.includes('body') ? 'a body' : 'not a body'} but was declared with ${b.type}`, file, b.line);
    }
    const interfaces = row ? [...row.interfaces] : [];

    clearCopiedModules(this.st.modules, interfaces, zh, this.view(), this.dropModule);

    if (mode === 'replace') {
      if (this.replacedType !== null && this.replacedType !== zh) {
        this.sink.error('replace-module-type', `${this.input.name}: ReplaceModule must keep the type (${this.replacedType}), not ${zh}`, file, b.line);
      }
      if (this.replacedTag === tag) {
        this.sink.error('replace-module-tag', `${this.input.name}: the replacement module needs a new tag, not ${tag}`, file, b.line);
      }
    }

    const isAi = row?.isAi ?? false;
    if (isAi && clearAiModules(this.st.modules, this.dropModule)) {
      // Locomotor sets live on the AI module's data; a replaced module takes its sets with it.
      for (let i = this.st.fields.length - 1; i >= 0; i--) {
        const f = this.st.fields[i]!;
        if (lower(f.node.key) !== 'locomotor') continue;
        this.st.fields.splice(i, 1);
        this.dropField(f);
      }
    }

    if (this.st.modules.some((m) => m.tag === tag)) {
      this.sink.error('duplicate-module-tag', `${this.input.name}: module tag ${tag} is used twice`, file, b.line);
    }
    this.st.modules.push({
      slot,
      zh,
      tag,
      block: { node: b, file },
      inherited: false,
      copied: false,
      inheritable: mode === 'inheritable',
      overrideable: mode === 'overrideable',
      interfaces,
      isAi,
    });
  }
}

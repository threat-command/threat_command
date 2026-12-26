// An INDEPENDENT reading of the Milestone 6b values (plan sections 6 and 10, WP-D acceptance 1), in the style of econOracle.ts: raw INI through `parseIni`, W3D through
// `readW3d` (the econOracle bone code), tokens through parseInt / parseFloat and an own `%` strip. It shares nothing with `rules/source`, `rules/map` or the name tables, so a
// mapper bug cannot hide behind itself. Hand-coded rules (each cited next to its reader):
//   1. the last occurrence of a key in a block wins;
//   2. a special power's key absent comes from `DefaultSpecialPower`, a science's from its constructor value;
//   3. a model's condition state is chosen with EA's SparseMatchFinder rule, written again here (most bits in common, then fewest extra bits, the first of equals).
// It reads: the special-power templates (reload, shared flag, required science, the view and radius keys), the sciences (prerequisites, cost), the `DeliverPayload`
// creation-list nuggets, the garrison fire-point bones per damage state, and the factions' purchase and shortcut command sets.
import { decodeIniText, parseIni } from '@threat-command/formats';
import type { IniBlock, IniField, Vfs } from '@threat-command/formats';
import { lastField } from './iniOracle';
import { modelBones } from './econOracle';

const lc = (s: string): string => s.toLowerCase();
const num = (f: IniField | undefined, def: number): number => (f && f.values.length > 0 ? parseFloat(f.values[0]!.replace('%', '')) : def);
const whole = (f: IniField | undefined, def: number): number => (f && f.values.length > 0 ? parseInt(f.values[0]!, 10) : def);
const flag = (f: IniField | undefined, def: boolean): boolean => (f && f.values.length > 0 ? lc(f.values[0]!) === 'yes' : def);
const text = (f: IniField | undefined): string | undefined => f?.values[0];

async function blocksUnder(vfs: Vfs, prefix: string): Promise<IniBlock[]> {
  const out: IniBlock[] = [];
  for (const k of vfs.list(prefix).map((f) => f.key).filter((x) => x.endsWith('.ini')).sort()) out.push(...parseIni(decodeIniText(await vfs.read(k)), k).blocks);
  return out;
}

export interface OraclePower {
  name: string; reloadMs: number; requiredScience: string | null; publicTimer: boolean; shared: boolean;
  detectionMs: number; viewDurationMs: number; viewRange: number; radiusCursorRadius: number; shortcut: boolean;
}
export interface OracleScience { name: string; prerequisites: string[]; cost: number; grantable: boolean }
export interface OracleFaction { name: string; side: string; rank1: string | null; rank3: string | null; rank8: string | null; shortcut: string | null }
export interface OraclePayload {
  ocl: string; index: number;
  transport: string | undefined; startAtPreferredHeight: boolean; startAtMaxSpeed: boolean; formationSize: number; formationSpacing: number;
  convergence: number; errorRadius: number; delayDeliveryMax: number; payload: { name: string; count: number }[];
  deliveryDistance: number; preOpenDistance: number; maxAttempts: number; dropDelay: number; dropOffset: [number, number, number]; dropVariance: [number, number, number];
  inheritTransportVelocity: boolean; exitPitchRate: number; parachuteDirectly: boolean; visibleItemsDroppedPerInterval: number; visibleNumBones: number;
  visiblePayloadTemplateName: string | undefined; visiblePayloadWeaponTemplate: string | undefined; selfDestructObject: boolean; fireWeapon: boolean;
  diveStart: number; diveEnd: number; strafingWeaponSlot: string | undefined; strafeLength: number; putInContainer: string | undefined;
}

export interface M6bOracle {
  powers: Map<string, OraclePower>;
  sciences: Map<string, OracleScience>;
  factions: Map<string, OracleFaction>;
  payloads: OraclePayload[];
  /** OCLs that hold at least one nugget other than DeliverPayload that the importer maps to a step or the skin */
  oclNuggets: Map<string, string[]>;
}

const coord = (f: IniField | undefined): [number, number, number] => {
  if (!f) return [0, 0, 0];
  const m = /X:\s*(\S+)\s+Y:\s*(\S+)\s+Z:\s*(\S+)/i.exec(f.values.join(' '));
  return m ? [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!)] : [0, 0, 0];
};

export async function readM6bOracle(vfs: Vfs): Promise<M6bOracle> {
  // special powers (SpecialPower.cpp:195-212); rule 2: DefaultSpecialPower supplies a key the template does not state
  const powers = new Map<string, OraclePower>();
  const raw = new Map<string, IniBlock>();
  for (const b of [...(await blocksUnder(vfs, 'data/ini/default/specialpower')), ...(await blocksUnder(vfs, 'data/ini/specialpower'))]) if (lc(b.type) === 'specialpower') raw.set(b.args[0]!, b);
  const def = raw.get('DefaultSpecialPower');
  const key = (b: IniBlock, k: string): IniField | undefined => lastField(b, k) ?? lastField(def, k);
  for (const [name, b] of raw) {
    if (name === 'DefaultSpecialPower') continue;
    const sci = text(key(b, 'RequiredScience'));
    powers.set(name, {
      name, reloadMs: whole(key(b, 'ReloadTime'), 0), requiredScience: sci === undefined || lc(sci) === 'none' ? null : sci,
      publicTimer: flag(key(b, 'PublicTimer'), false), shared: flag(key(b, 'SharedSyncedTimer'), false),
      detectionMs: whole(key(b, 'DetectionTime'), 0), viewDurationMs: whole(key(b, 'ViewObjectDuration'), 0), viewRange: num(key(b, 'ViewObjectRange'), 0),
      radiusCursorRadius: num(key(b, 'RadiusCursorRadius'), 0), shortcut: flag(key(b, 'ShortcutPower'), false),
    });
  }

  // sciences (Science.cpp): prerequisites, purchase cost, grantable
  const sciences = new Map<string, OracleScience>();
  for (const b of await blocksUnder(vfs, 'data/ini/science')) {
    if (lc(b.type) !== 'science') continue;
    sciences.set(b.args[0]!, {
      name: b.args[0]!, prerequisites: [...(lastField(b, 'PrerequisiteSciences')?.values ?? [])].filter((v) => lc(v) !== 'none'),
      cost: whole(lastField(b, 'SciencePurchasePointCost'), 0), grantable: flag(lastField(b, 'IsGrantable'), false),
    });
  }

  // player templates (PlayerTemplate.cpp): the purchase command sets and the power shortcut set
  const factions = new Map<string, OracleFaction>();
  for (const b of await blocksUnder(vfs, 'data/ini/playertemplate')) {
    if (lc(b.type) !== 'playertemplate') continue;
    const set = (k: string): string | null => { const v = text(lastField(b, k)); return v === undefined || lc(v) === 'none' ? null : v; };
    factions.set(b.args[0]!, {
      name: b.args[0]!, side: lc(text(lastField(b, 'Side')) ?? ''), rank1: set('PurchaseScienceCommandSetRank1'), rank3: set('PurchaseScienceCommandSetRank3'),
      rank8: set('PurchaseScienceCommandSetRank8'), shortcut: set('SpecialPowerShortcutCommandSet'),
    });
  }

  // DeliverPayload nuggets (ObjectCreationList.cpp:249-540, DeliverPayloadAIUpdate.cpp:60-102); the nugget's own constructor values, the data class's for the rest
  const payloads: OraclePayload[] = [];
  const oclNuggets = new Map<string, string[]>();
  // a list defined twice is replaced by its later definition
  const oclBlocks = new Map<string, IniBlock>();
  for (const b of await blocksUnder(vfs, 'data/ini/objectcreationlist')) if (lc(b.type) === 'objectcreationlist') oclBlocks.set(b.args[0]!, b);
  for (const b of oclBlocks.values()) {
    const nuggets = b.entries.filter((e): e is IniBlock => e.kind === 'block').map((e) => e.type);
    oclNuggets.set(b.args[0]!, nuggets);
    let index = 0;
    for (const n of b.entries) {
      if (n.kind !== 'block' || lc(n.type) !== 'deliverpayload') continue;
      const payload = n.entries.filter((e): e is IniField => e.kind === 'field' && lc(e.key) === 'payload')
        .map((e) => ({ name: e.values[0]!, count: e.values[1] === undefined ? 1 : parseInt(e.values[1], 10) }));
      const f = (k: string): IniField | undefined => lastField(n, k);
      payloads.push({
        ocl: b.args[0]!, index: index++, transport: text(f('Transport')), startAtPreferredHeight: flag(f('StartAtPreferredHeight'), true), startAtMaxSpeed: flag(f('StartAtMaxSpeed'), false),
        formationSize: whole(f('FormationSize'), 1), formationSpacing: num(f('FormationSpacing'), 25), convergence: num(f('WeaponConvergenceFactor'), 0),
        errorRadius: num(f('WeaponErrorRadius'), 0), delayDeliveryMax: whole(f('DelayDeliveryMax'), 0), payload,
        deliveryDistance: num(f('DeliveryDistance'), 0), preOpenDistance: num(f('PreOpenDistance'), 0), maxAttempts: whole(f('MaxAttempts'), 1), dropDelay: whole(f('DropDelay'), 0),
        dropOffset: coord(f('DropOffset')), dropVariance: coord(f('DropVariance')), inheritTransportVelocity: flag(f('InheritTransportVelocity'), false),
        exitPitchRate: num(f('ExitPitchRate'), 0), parachuteDirectly: flag(f('ParachuteDirectly'), false), visibleItemsDroppedPerInterval: whole(f('VisibleItemsDroppedPerInterval'), 0),
        visibleNumBones: whole(f('VisibleNumBones'), 0), visiblePayloadTemplateName: text(f('VisiblePayloadTemplateName')), visiblePayloadWeaponTemplate: text(f('VisiblePayloadWeaponTemplate')),
        selfDestructObject: flag(f('SelfDestructObject'), false), fireWeapon: flag(f('FireWeapon'), false), diveStart: num(f('DiveStartDistance'), 0), diveEnd: num(f('DiveEndDistance'), 0),
        strafingWeaponSlot: text(f('StrafingWeaponSlot')), strafeLength: num(f('StrafeLength'), 0), putInContainer: text(f('PutInContainer')),
      });
    }
  }
  return { powers, sciences, factions, payloads, oclNuggets };
}

// ── garrison fire points ──────────────────────────────────────────────────────────

/** The model a Draw module shows for a set of model-condition names (upper case, as the INI spells them) by the SparseMatchFinder rule (SparseMatchFinder.h:123-170). */
export function modelForFlags(draw: IniBlock, flags: readonly string[]): string | undefined {
  const query = new Set(flags.map((x) => x.toUpperCase()));
  // `ConditionState = A B` opens one state with one condition set; an `AliasConditionState = C D` line AFTER a state's End adds another set to the state before it
  const states: { block: IniBlock; sets: string[][] }[] = [];
  for (const e of draw.entries) {
    if (e.kind === 'block' && /conditionstate/i.test(e.type) && lc(e.type) !== 'transitionstate') {
      states.push({ block: e, sets: [lc(e.type) === 'defaultconditionstate' ? [] : e.args.filter((a) => a !== '=').map((a) => a.toUpperCase()).filter((a) => a !== 'NONE')] });
    } else if (e.kind === 'field' && lc(e.key) === 'aliasconditionstate' && states.length > 0) {
      states[states.length - 1]!.sets.push(e.values.map((v) => v.toUpperCase()));
    }
  }
  let best: IniBlock | undefined;
  let bestMatch = 0;
  let bestExtra = 999;
  for (const s of states) {
    for (let i = s.sets.length - 1; i >= 0; i--) {
      const yes = s.sets[i]!;
      const match = yes.filter((y) => query.has(y)).length;
      const extra = yes.length - match;
      if (match > bestMatch || (match >= bestMatch && extra < bestExtra)) { best = s.block; bestMatch = match; bestExtra = extra; }
    }
  }
  const m = text(lastField(best, 'Model'));
  return m === undefined || lc(m) === 'none' ? undefined : lc(m);
}

/** `FIREPOINT01 ..` bones of the model, up to `max`, stopping at the first missing index (Drawable::getPristineBonePositions). */
export async function bonesSeries(vfs: Vfs, model: string | undefined, prefix: string, max: number): Promise<[number, number, number][]> {
  if (model === undefined) return [];
  const bones = await modelBones(vfs, model);
  if (!bones) return [];
  const out: [number, number, number][] = [];
  for (let i = 1; i <= 99 && out.length < max; i++) {
    const p = bones.get(`${prefix}${String(i).padStart(2, '0')}`.toLowerCase());
    if (!p) break;
    out.push(p);
  }
  return out;
}

/** Names of the readers this oracle offers, for the stub list of the plan (a test asserts the list is the real exports). */
export const M6B_ORACLE_READERS: readonly string[] = ['readM6bOracle', 'modelForFlags', 'bonesSeries'];

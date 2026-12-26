import { field } from '@threat-command/formats';
import type { IniBlock, IniField } from '@threat-command/formats';
import type { AnimationModeV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagError, diagWarning } from '../diagnostics';
import { ANIMATION_FLAG_NAMES, MODEL_CONDITION_NAMES, applyBitList, toEngineCondition } from './conditions';

/*
 * Draw modules (`Draw = W3DModelDraw ModuleTag_01 ... End`), parsed with the exact semantics of
 * `W3DModelDrawModuleData::parseConditionState` (plan section 3.5). In short:
 *   - A `ConditionState` or `TransitionState` STARTS AS A COPY of the `DefaultConditionState` (model,
 *     hide/show list, turrets, animations, mode, flags, speed range). Its transition keys are cleared.
 *   - Copied animations are flagged: the first `Animation`/`IdleAnimation` line of the new state clears them;
 *     a state with no animation line keeps the default's.
 *   - Hide/show lines update an existing entry by name, or append. `HideSubObject = None` clears the list.
 *   - `AliasConditionState` is a field that adds another condition set to the PREVIOUS ConditionState.
 */

export type DrawRenderer = 'model' | 'tree' | 'none' | 'unsupported';

export interface TurretSource {
  slot: 'main' | 'alt';
  /** lowercase bone name, null when not set */
  yawBone: string | null;
  pitchBone: string | null;
  artYawDeg: number;
  artPitchDeg: number;
}

/** The four per-weapon-slot bone names of a state (`parseWeaponBoneName`); lowercase, null when unset or `None`. */
export interface WeaponBoneNames {
  fireFx: string | null;
  recoil: string | null;
  muzzleFlash: string | null;
  launch: string | null;
}

export type WeaponBoneKind = keyof WeaponBoneNames;

/** `TheWeaponSlotTypeNames`, in slot order. */
export const WEAPON_SLOTS = ['PRIMARY', 'SECONDARY', 'TERTIARY'] as const;

const WEAPON_BONE_FIELDS: Readonly<Record<string, WeaponBoneKind>> = {
  weaponfirefxbone: 'fireFx',
  weaponrecoilbone: 'recoil',
  weaponmuzzleflash: 'muzzleFlash',
  weaponlaunchbone: 'launch',
};

export interface DrawStateData {
  /** OR of AND-sets of engine condition names; [[]] is the default / no-condition state */
  conditions: string[][];
  /** lowercase model name; null for `Model = NONE` */
  model: string | null;
  animations: { name: string; idle: boolean; distanceCovered: number }[];
  mode: AnimationModeV0;
  flags: string[];
  speedRange: [number, number];
  /** in INI order; names are lowercase */
  hideShow: { name: string; hide: boolean }[];
  transitionKey: string | null;
  finishKey: string | null;
  turrets: TurretSource[];
  /** one entry per weapon slot (PRIMARY, SECONDARY, TERTIARY) */
  weaponBones: WeaponBoneNames[];
  /** `ParticleSysBone = <bone> <system>` lines, in INI order (copied from the default state like the rest); lowercase bone, system as written */
  particleBones: { bone: string; system: string }[];
  /** `WeaponHideShowBone = <slot> <bone>`: one entry per weapon slot, lowercase, null when unset */
  weaponHideShow: (string | null)[];
  line: number;
}

export interface DrawModuleData {
  type: string;
  tag: string;
  renderer: DrawRenderer;
  states: DrawStateData[];
  transitions: (DrawStateData & { from: string; to: string })[];
  /** index into `states` of the DefaultConditionState, else of the first state; -1 when there are no states */
  defaultIndex: number;
  ignoreConditions: string[];
  /** lowercase bone name in another module's model, or null */
  attachToBoneInAnotherModule: string | null;
  okToChangeModelColor: boolean;
  treeModel?: string;
  diagnostics: Diagnostic[];
}

const MODEL_DRAWS = new Set([
  'w3dmodeldraw', 'w3dtankdraw', 'w3dtruckdraw', 'w3dtanktruckdraw', 'w3doverlordtankdraw', 'w3doverlordtruckdraw',
  'w3doverlordaircraftdraw', 'w3dpolicecardraw', 'w3dsupplydraw', 'w3ddependencymodeldraw', 'w3dsciencemodeldraw',
]);

/** The INI block a parsed module came from (a side table, so the parsed shape stays what the tests pin); the WP-B draw readers take the module-level fields from it. */
const RAW_BLOCKS = new WeakMap<DrawModuleData, IniBlock>();
export function drawModuleBlock(d: DrawModuleData): IniBlock | undefined {
  return RAW_BLOCKS.get(d);
}

export function rendererOf(type: string): DrawRenderer {
  const t = type.toLowerCase();
  if (MODEL_DRAWS.has(t)) return 'model';
  if (t === 'w3dtreedraw') return 'tree';
  if (t === 'w3ddefaultdraw') return 'none';
  return 'unsupported';
}

const ANIM_MODES: Readonly<Record<string, AnimationModeV0>> = {
  MANUAL: 'manual',
  LOOP: 'loop',
  ONCE: 'once',
  LOOP_PINGPONG: 'pingPong',
  LOOP_BACKWARDS: 'loopBackwards',
  ONCE_BACKWARDS: 'onceBackwards',
};

/** Parse-time state: the public data plus the bookkeeping the engine keeps in `m_iniReadFlags`. */
interface Working {
  conditions: string[][];
  /** undefined = no Model line seen yet (an error at the end of the state) */
  model: string | null | undefined;
  animations: DrawStateData['animations'];
  mode: AnimationModeV0;
  flagNames: string[]; // INI spelling
  speedRange: [number, number];
  hideShow: DrawStateData['hideShow'];
  transitionKey: string | null;
  finishKey: string | null;
  turrets: [TurretSource, TurretSource];
  weaponBones: WeaponBoneNames[];
  particleBones: { bone: string; system: string }[];
  weaponHideShow: (string | null)[];
  animsCopied: boolean;
  gotIdle: boolean;
  gotNonIdle: boolean;
  line: number;
}

const blankWeaponBones = (): WeaponBoneNames[] =>
  WEAPON_SLOTS.map(() => ({ fireFx: null, recoil: null, muzzleFlash: null, launch: null }));

const blankTurret = (slot: 'main' | 'alt'): TurretSource => ({ slot, yawBone: null, pitchBone: null, artYawDeg: 0, artPitchDeg: 0 });

function blankState(line: number): Working {
  return {
    conditions: [[]], model: undefined, animations: [], mode: 'once', flagNames: [], speedRange: [1, 1],
    hideShow: [], transitionKey: null, finishKey: null, turrets: [blankTurret('main'), blankTurret('alt')],
    weaponBones: blankWeaponBones(), particleBones: [], weaponHideShow: WEAPON_SLOTS.map(() => null),
    animsCopied: false, gotIdle: false, gotNonIdle: false, line,
  };
}

function cloneOf(src: Working, line: number): Working {
  return {
    ...src,
    conditions: [],
    animations: src.animations.map((a) => ({ ...a })),
    flagNames: [...src.flagNames],
    speedRange: [...src.speedRange],
    hideShow: src.hideShow.map((h) => ({ ...h })),
    turrets: [{ ...src.turrets[0] }, { ...src.turrets[1] }],
    weaponBones: src.weaponBones.map((b) => ({ ...b })),
    particleBones: src.particleBones.map((p) => ({ ...p })),
    weaponHideShow: [...src.weaponHideShow],
    line,
  };
}

const isNone = (s: string | undefined): boolean => s !== undefined && s.toLowerCase() === 'none';
const lowerOrNull = (s: string | undefined): string | null => (s === undefined || isNone(s) ? null : s.toLowerCase());

function toData(w: Working): DrawStateData {
  const turrets = w.turrets.filter((t) => t.yawBone !== null || t.pitchBone !== null).map((t) => ({ ...t }));
  return {
    conditions: w.conditions.map((c) => [...c]),
    model: w.model ?? null,
    animations: w.animations.map((a) => ({ ...a })),
    mode: w.mode,
    flags: w.flagNames.map(toEngineCondition),
    speedRange: [w.speedRange[0], w.speedRange[1]],
    hideShow: w.hideShow.map((h) => ({ ...h })),
    transitionKey: w.transitionKey,
    finishKey: w.finishKey,
    turrets,
    weaponBones: w.weaponBones.map((b) => ({ ...b })),
    particleBones: w.particleBones.map((p) => ({ ...p })),
    weaponHideShow: [...w.weaponHideShow],
    line: w.line,
  };
}

const yes = (v: string | undefined): boolean => v !== undefined && /^(yes|true|1)$/i.test(v);

/** Parses one `Draw` block. `file` is only used to label diagnostics. */
export function parseDrawModule(block: IniBlock, file?: string): DrawModuleData {
  const type = block.args[0] ?? '';
  const tag = block.args[1] ?? '';
  const renderer = rendererOf(type);
  const diagnostics: Diagnostic[] = [];
  const err = (code: string, msg: string, line: number): void => void diagnostics.push(diagError(code, msg, { file, line }));
  const warn = (code: string, msg: string, line: number): void => void diagnostics.push(diagWarning(code, msg, { file, line }));

  const out: DrawModuleData = {
    type, tag, renderer, states: [], transitions: [], defaultIndex: -1, ignoreConditions: [],
    attachToBoneInAnotherModule: null, okToChangeModelColor: false, diagnostics,
  };

  RAW_BLOCKS.set(out, block);
  if (type === '') err('draw-without-type', 'Draw block has no module type', block.line);

  if (renderer === 'tree') {
    const name = field(block, 'ModelName')?.values[0];
    if (name !== undefined && !isNone(name)) {
      out.treeModel = name.toLowerCase();
      const s = blankState(block.line);
      s.model = out.treeModel;
      out.states.push(toData(s));
      out.defaultIndex = 0;
    } else {
      warn('tree-without-model', `${type} has no ModelName`, block.line);
    }
    return out;
  }
  if (renderer === 'none') return out;
  if (renderer === 'unsupported') {
    warn('unsupported-draw', `draw module ${type} is not supported`, block.line);
    return out;
  }

  const states: Working[] = [];
  const transitions: { from: string; to: string; w: Working }[] = [];
  let defaultIdx = -1;
  let ignore: string[] = [];

  const setKey = (sets: readonly string[][]): Set<string> => new Set(sets.map((s) => s.join('+')));
  const existingSets = (): Set<string> => setKey(states.flatMap((s) => s.conditions));
  const intersectsIgnored = (names: string[]): boolean => names.some((n) => ignore.map(toEngineCondition).includes(n));

  /** Checks shared by ConditionState and AliasConditionState. */
  const checkConditions = (names: string[], line: number): void => {
    if (intersectsIgnored(names)) err('condition-in-ignore-list', 'a state uses a condition listed in IgnoreConditionStates', line);
    if (names.length === 0 && defaultIdx >= 0) err('default-and-none', 'a Default state and a Conditions=None state may not both exist', line);
    if (existingSets().has(names.join('+'))) err('duplicate-condition-state', `duplicate condition state [${names.join(' ')}]`, line);
  };

  const readConditions = (tokens: readonly string[], line: number): string[] => {
    const r = applyBitList([], tokens, MODEL_CONDITION_NAMES);
    if (r.mixedOps) err('mixed-condition-ops', 'plain names and +/- cannot be mixed in a condition list', line);
    for (const u of r.unknown) warn('unknown-condition', `unknown model condition "${u}"`, line);
    return r.names.map(toEngineCondition);
  };

  const readStateFields = (w: Working, body: IniBlock): void => {
    for (const e of body.entries) {
      if (e.kind === 'block') {
        warn('unexpected-nested-block', `unexpected block ${e.type} inside a state`, e.line);
        continue;
      }
      applyStateField(w, e, err, warn);
    }
  };

  const finishState = (w: Working, kind: 'state' | 'transition', line: number): void => {
    if (w.model === undefined) {
      err('missing-model-name', 'every state needs a Model (or a DefaultConditionState to copy one from)', line);
      w.model = null;
    }
    if (w.gotIdle && w.gotNonIdle) err('idle-and-nonidle', 'a state may not mix Animation and IdleAnimation', line);
    if (w.gotIdle && w.mode !== 'once' && w.mode !== 'onceBackwards') err('idle-mode', 'idle animations must use ONCE or ONCE_BACKWARDS', line);
    if (kind === 'transition') {
      if (w.gotIdle) err('transition-idle', 'transition states may not use IdleAnimation', line);
      if (w.mode !== 'once' && w.mode !== 'onceBackwards') err('transition-mode', 'transition states must use ONCE or ONCE_BACKWARDS', line);
      if (w.transitionKey !== null || w.finishKey !== null) err('transition-keys', 'transition states may not set TransitionKey or WaitForStateToFinishIfPossible', line);
    }
  };

  for (const entry of block.entries) {
    if (entry.kind === 'block') {
      const t = entry.type.toLowerCase();
      if (t === 'defaultconditionstate') {
        if (defaultIdx >= 0) err('duplicate-default-state', 'only one DefaultConditionState is allowed', entry.line);
        else if (states.length > 0) err('default-not-first', 'DefaultConditionState must be the first state', entry.line);
        if (entry.args.length > 0) err('default-with-args', 'DefaultConditionState takes no arguments', entry.line);
        const w = blankState(entry.line);
        readStateFields(w, entry);
        finishState(w, 'state', entry.line);
        if (defaultIdx < 0) defaultIdx = states.length;
        states.push(w);
      } else if (t === 'conditionstate') {
        const base = defaultIdx >= 0 ? states[defaultIdx]! : undefined;
        const w = base ? cloneOf(base, entry.line) : blankState(entry.line);
        if (base) w.animsCopied = true;
        const names = readConditions(entry.args, entry.line);
        w.conditions = [names];
        if (!base && states.length === 0 && names.length > 0) {
          err('first-state-needs-none', 'without a DefaultConditionState the first ConditionState must be NONE', entry.line);
        }
        checkConditions(names, entry.line);
        readStateFields(w, entry);
        finishState(w, 'state', entry.line);
        states.push(w);
      } else if (t === 'transitionstate') {
        const from = (entry.args[0] ?? '').toLowerCase();
        const to = (entry.args[1] ?? '').toLowerCase();
        if (from === to) err('transition-identical', 'a transition between two identical states is not allowed', entry.line);
        const base = defaultIdx >= 0 ? states[defaultIdx]! : undefined;
        const w = base ? cloneOf(base, entry.line) : blankState(entry.line);
        if (base) {
          w.animsCopied = true;
          w.transitionKey = null;
          w.finishKey = null;
        }
        w.conditions = [];
        readStateFields(w, entry);
        finishState(w, 'transition', entry.line);
        transitions.push({ from, to, w });
      } else {
        warn('unexpected-nested-block', `unexpected block ${entry.type} in a draw module`, entry.line);
      }
      continue;
    }

    switch (entry.key.toLowerCase()) {
      case 'aliasconditionstate': {
        const prev = states[states.length - 1];
        if (!prev) {
          err('alias-without-state', 'AliasConditionState must follow a ConditionState', entry.line);
          break;
        }
        const names = readConditions(entry.values, entry.line);
        checkConditions(names, entry.line);
        prev.conditions.push(names);
        break;
      }
      case 'ignoreconditionstates': {
        ignore = applyBitList(ignore, entry.values, MODEL_CONDITION_NAMES).names;
        break;
      }
      case 'attachtoboneinanothermodule':
        out.attachToBoneInAnotherModule = lowerOrNull(entry.values[0]);
        break;
      case 'oktochangemodelcolor':
        out.okToChangeModelColor = yes(entry.values[0]);
        break;
      default:
        break;
    }
  }

  out.ignoreConditions = ignore.map(toEngineCondition);
  out.states = states.map(toData);
  out.transitions = transitions.map((t) => ({ ...toData(t.w), from: t.from, to: t.to }));
  out.defaultIndex = states.length === 0 ? -1 : defaultIdx >= 0 ? defaultIdx : 0;
  return out;
}

type Report = (code: string, msg: string, line: number) => void;

/** Applies one field of a state block (`parseConditionState`'s `myFieldParse` table). Other fields are ignored. */
function applyStateField(w: Working, f: IniField, err: Report, warn: Report): void {
  const v = f.values;
  switch (f.key.toLowerCase()) {
    case 'model': {
      if (v[0] === undefined) err('missing-model-name', 'Model has no value', f.line);
      else w.model = isNone(v[0]) ? null : v[0].toLowerCase();
      break;
    }
    case 'turret':
      w.turrets[0].yawBone = lowerOrNull(v[0]);
      break;
    case 'turretpitch':
      w.turrets[0].pitchBone = lowerOrNull(v[0]);
      break;
    case 'turretartangle':
      w.turrets[0].artYawDeg = Number(v[0] ?? 0);
      break;
    case 'turretartpitch':
      w.turrets[0].artPitchDeg = Number(v[0] ?? 0);
      break;
    case 'altturret':
      w.turrets[1].yawBone = lowerOrNull(v[0]);
      break;
    case 'altturretpitch':
      w.turrets[1].pitchBone = lowerOrNull(v[0]);
      break;
    case 'altturretartangle':
      w.turrets[1].artYawDeg = Number(v[0] ?? 0);
      break;
    case 'altturretartpitch':
      w.turrets[1].artPitchDeg = Number(v[0] ?? 0);
      break;
    case 'weaponfirefxbone':
    case 'weaponrecoilbone':
    case 'weaponmuzzleflash':
    case 'weaponlaunchbone': {
      const slot = WEAPON_SLOTS.indexOf((v[0] ?? '').toUpperCase() as (typeof WEAPON_SLOTS)[number]);
      if (slot < 0) {
        err('bad-weapon-slot', `${f.key} has unknown weapon slot "${v[0] ?? ''}"`, f.line);
        break;
      }
      w.weaponBones[slot]![WEAPON_BONE_FIELDS[f.key.toLowerCase()]!] = lowerOrNull(v[1]);
      break;
    }
    case 'weaponhideshowbone': {
      const slot = WEAPON_SLOTS.indexOf((v[0] ?? '').toUpperCase() as (typeof WEAPON_SLOTS)[number]);
      if (slot < 0) err('bad-weapon-slot', `${f.key} has unknown weapon slot "${v[0] ?? ''}"`, f.line);
      else w.weaponHideShow[slot] = lowerOrNull(v[1]);
      break;
    }
    case 'particlesysbone': {
      const bone = (v[0] ?? '').toLowerCase();
      const system = v[1] ?? '';
      if (bone !== '' && system !== '') w.particleBones.push({ bone, system });
      break;
    }
    case 'showsubobject':
    case 'hidesubobject': {
      const hide = f.key.toLowerCase() === 'hidesubobject';
      if (isNone(v[0])) {
        w.hideShow = [];
        break;
      }
      for (const raw of v) {
        const name = raw.toLowerCase();
        const existing = w.hideShow.filter((h) => h.name === name);
        if (existing.length > 0) for (const h of existing) h.hide = hide;
        else w.hideShow.push({ name, hide });
      }
      break;
    }
    case 'animation':
    case 'idleanimation': {
      const idle = f.key.toLowerCase() === 'idleanimation';
      const name = (v[0] ?? '').toLowerCase();
      const distance = v[1] !== undefined ? Number(v[1]) : 0;
      let repeat = v[2] !== undefined ? Math.trunc(Number(v[2])) : 1;
      if (!Number.isFinite(repeat) || repeat < 1) repeat = 1;
      if (w.animsCopied) {
        w.animsCopied = false;
        w.gotIdle = false;
        w.gotNonIdle = false;
        w.animations = [];
      }
      if (idle) w.gotIdle = true;
      else w.gotNonIdle = true;
      if (name !== '' && name !== 'none') {
        for (let i = 0; i < repeat; i++) w.animations.push({ name, idle, distanceCovered: Number.isFinite(distance) ? distance : 0 });
      }
      break;
    }
    case 'animationmode': {
      const mode = ANIM_MODES[(v[0] ?? '').toUpperCase()];
      if (mode === undefined) err('bad-animation-mode', `unknown AnimationMode "${v[0] ?? ''}"`, f.line);
      else w.mode = mode;
      break;
    }
    case 'transitionkey':
      w.transitionKey = v[0] === undefined ? null : v[0].toLowerCase();
      break;
    case 'waitforstatetofinishifpossible':
      w.finishKey = v[0] === undefined ? null : v[0].toLowerCase();
      break;
    case 'flags': {
      const r = applyBitList(w.flagNames, v, ANIMATION_FLAG_NAMES);
      if (r.mixedOps) err('mixed-flag-ops', 'plain names and +/- cannot be mixed in Flags', f.line);
      for (const u of r.unknown) warn('unknown-animation-flag', `unknown animation flag "${u}"`, f.line);
      w.flagNames = r.names;
      break;
    }
    case 'animationspeedfactorrange': {
      const lo = Number(v[0]);
      const hi = Number(v[1]);
      if (Number.isFinite(lo) && Number.isFinite(hi)) w.speedRange = [lo, hi];
      else err('bad-speed-range', 'AnimationSpeedFactorRange needs two numbers', f.line);
      break;
    }
    default:
      break;
  }
}

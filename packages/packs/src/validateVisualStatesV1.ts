// The validator, JSON Schema and v0 converter of gen.visual-states/1 (schema.ts `VisualStatesV1`, docs/formats/visual-states-v1.md; plan docs/plans/milestone-look.md 5.5).
// Described once as a table in mapSchema.ts' vocabulary; tests/lookSchemas.test.ts keeps visual-states-v1.schema.json equal to the rendering.
import { arr, bool, check, int, lit, nstr, num, obj, oneOf, render, str, tuple, nullable, path } from './mapSchema';
import type { T } from './mapSchema';
import type { VisualPartV0, VisualPartV1, VisualStatesV0, VisualStatesV1, VisualStateV0, VisualStateV1, VisualTransitionV0, VisualTransitionV1 } from './schema';
import { ANIMATION_MODES, TURRET_SLOTS } from './validate';
import type { ValidationIssue, ValidationResult } from './validate';

export const RENDERERS_V1 = ['model', 'tree', 'none', 'laser', 'stream', 'tracer', 'rope', 'debris', 'unsupported'] as const;
export const WEAPON_SLOT_NAMES_V1 = ['primary', 'secondary', 'tertiary'] as const;
export const TIRE_ROLES_V1 = ['frontLeft', 'frontRight', 'rearLeft', 'rearRight', 'midFrontLeft', 'midFrontRight', 'midRearLeft', 'midRearRight', 'midMidLeft', 'midMidRight'] as const;
export const SHADOW_TYPES_V1 = ['none', 'volume', 'decal', 'alphaDecal', 'additiveDecal', 'dynamicDecal', 'projection'] as const;

const nonEmpty: T = { k: 'str', nonEmpty: true };
const variant = (...alts: T[]): T => ({ k: 'or', of: alts });

const animRef = obj({ asset: nullable(path), clip: nonEmpty, idle: bool, distanceCovered: num });
const turret = obj({ slot: oneOf(...TURRET_SLOTS), yawNode: nstr, pitchNode: nstr, artYawDeg: num, artPitchDeg: num });
const particle = obj({ bone: nonEmpty, system: nonEmpty });
const fireBones = obj({ slot: oneOf(...WEAPON_SLOT_NAMES_V1), fxBone: nstr, launchBone: nstr, muzzleFlash: nstr, recoilBone: nstr, hideShowBone: nstr });
/** The fields a state and a transition share. */
const animatedBody: Record<string, T> = {
  model: nullable(path), animations: arr(animRef), animationMode: oneOf(...ANIMATION_MODES), animationFlags: arr(str), speedRange: tuple(num, num),
  hiddenNodes: arr(str), turrets: arr(turret), particles: arr(particle), fireBones: arr(fireBones),
};
const tankMotion: Record<string, T> = {
  treadRate: num, treadDriveFraction: num, treadPivotFraction: num, treadDebrisLeft: nstr, treadDebrisRight: nstr,
};
const truckMotion: Record<string, T> = {
  tires: arr(obj({ bone: nonEmpty, role: oneOf(...TIRE_ROLES_V1) })), rotationMultiplier: num, powerslideRotationAddition: num, rotationDamping: num,
  dust: nstr, dirtSpray: nstr, powerslide: nstr, cab: nullable(obj({ bone: nonEmpty, factor: num })), trailer: nullable(obj({ bone: nonEmpty, factor: num })),
};

/** One part; `note` is optional (a part carries it only when the importer had something to say), which mapSchema's `obj` helper cannot say, so the node is built by hand. */
const part: T = {
  k: 'obj',
  optional: ['note'],
  props: {
    key: nonEmpty, renderer: oneOf(...RENDERERS_V1), note: str,
    attachTo: nullable(obj({ part: nonEmpty, bone: nonEmpty })), teamColor: bool, ignoreConditions: arr(str), defaultState: int(0),
    states: arr(obj({ conditions: arr(arr(nonEmpty)), ...animatedBody, transitionKey: nstr, finishKey: nstr, waitForFinish: bool })),
    transitions: arr(obj({ fromKey: nonEmpty, toKey: nonEmpty, ...animatedBody })),
    procedural: nullable(variant(
      obj({ kind: lit('tank'), overlord: bool, ...tankMotion }),
      obj({ kind: lit('truck'), overlord: bool, ...truckMotion }),
      obj({ kind: lit('tankTruck'), overlord: bool, tank: obj(tankMotion), truck: obj(truckMotion) }),
      obj({ kind: lit('supply'), bonePrefix: nonEmpty }),
      obj({ kind: lit('policeCar') }),
    )),
    recoil: nullable(obj({ initialSpeed: num, maxDistance: num, damping: num, settleSpeed: num })),
    trackMarks: nullable(obj({ texture: nonEmpty, asset: nullable(path) })),
  },
};

export const VISUAL_STATES_V1_TYPE: T = obj({
  schema: lit('gen.visual-states/1'),
  id: str,
  parts: arr(part),
  shadow: obj({ type: oneOf(...SHADOW_TYPES_V1), size: tuple(num, num), offset: tuple(num, num), texture: nullable(path) }),
  warnings: arr(str),
});

export const VISUAL_STATES_V1_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'visual-states-v1.schema.json': { title: 'gen.visual-states/1', type: VISUAL_STATES_V1_TYPE },
};

export function renderVisualStatesV1Schema(file: string): string {
  const entry = VISUAL_STATES_V1_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no visual-states schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

/** Hidden nodes: sorted ascending (UTF-16) and unique, as in v0. */
function checkHidden(at: string, nodes: readonly string[], out: ValidationIssue[]): void {
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1] as string;
    const cur = nodes[i] as string;
    if (prev === cur) out.push({ path: `${at}[${i}]`, message: `duplicate hidden node "${cur}"` });
    else if (prev > cur) { out.push({ path: at, message: `hiddenNodes must be sorted ascending (UTF-16 order): "${prev}" before "${cur}"` }); return; }
  }
}

export function validateVisualStatesV1(v: unknown): ValidationResult<VisualStatesV1> {
  const errors: ValidationIssue[] = [];
  if (check(v, VISUAL_STATES_V1_TYPE, '$', errors)) {
    const d = v as VisualStatesV1;
    const keys = new Set<string>();
    d.parts.forEach((part, i) => {
      const p = `$.parts[${i}]`;
      if (keys.has(part.key)) errors.push({ path: `${p}.key`, message: `duplicate part key "${part.key}"` });
      keys.add(part.key);
      if (part.attachTo !== null) {
        if (part.attachTo.part === part.key) errors.push({ path: `${p}.attachTo.part`, message: 'a part cannot attach to itself' });
        else if (!d.parts.some((o) => o.key === part.attachTo!.part)) errors.push({ path: `${p}.attachTo.part`, message: `no part with key "${part.attachTo.part}"` });
      }
      const bodies: [string, { speedRange: [number, number]; hiddenNodes: string[]; animations: { distanceCovered: number }[] }][] = [
        ...part.states.map((s, j) => [`${p}.states[${j}]`, s] as [string, VisualStateV1]),
        ...part.transitions.map((t, j) => [`${p}.transitions[${j}]`, t] as [string, VisualTransitionV1]),
      ];
      for (const [at, b] of bodies) {
        if (b.speedRange[0] < 0 || b.speedRange[0] > b.speedRange[1]) errors.push({ path: `${at}.speedRange`, message: 'expected 0 <= min <= max' });
        checkHidden(`${at}.hiddenNodes`, b.hiddenNodes, errors);
        b.animations.forEach((a, k) => { if (a.distanceCovered < 0) errors.push({ path: `${at}.animations[${k}].distanceCovered`, message: 'must be >= 0' }); });
      }
      part.states.forEach((s, j) => { if (s.conditions.length === 0) errors.push({ path: `${p}.states[${j}].conditions`, message: 'needs at least one condition set ([[]] for default)' }); });
      if (part.states.length === 0 ? part.defaultState !== 0 : part.defaultState >= part.states.length) errors.push({ path: `${p}.defaultState`, message: `out of range for ${part.states.length} states` });
      if (part.states.length === 0 && (part.renderer === 'model' || part.renderer === 'tree')) errors.push({ path: `${p}.states`, message: `renderer "${part.renderer}" needs at least one state` });
      if (part.procedural !== null && part.renderer !== 'model') errors.push({ path: `${p}.procedural`, message: 'procedural motion belongs to a model part' });
    });
  }
  return errors.length === 0 ? { ok: true, errors: [], value: v as VisualStatesV1 } : { ok: false, errors };
}

const DEFAULT_SHADOW: VisualStatesV1['shadow'] = { type: 'none', size: [0, 0], offset: [0, 0], texture: null };

/**
 * gen.visual-states/0 -> gen.visual-states/1 without game data: every v0 field is kept as it is, and the new ones take their no-effect defaults (no particles, no fire bones, no
 * finish wait, no procedural motion, no recoil, no track marks, no shadow). A part that was `unsupported` stays so (a re-import by WP-B turns it into a real renderer). A re-import
 * fills the real values; this exists so an old pack still loads. Pure: the input is not changed and nothing is shared with the result.
 */
export function upgradeVisualStatesV0(doc: VisualStatesV0): VisualStatesV1 {
  const state = (s: VisualStateV0): VisualStateV1 => ({ ...cloneBody(s), conditions: s.conditions.map((set) => [...set]), transitionKey: s.transitionKey, finishKey: s.finishKey, particles: [], fireBones: [], waitForFinish: false });
  const transition = (t: VisualTransitionV0): VisualTransitionV1 => ({ ...cloneBody(t), fromKey: t.fromKey, toKey: t.toKey, particles: [], fireBones: [] });
  const part = (p: VisualPartV0): VisualPartV1 => ({
    key: p.key, renderer: p.renderer, ...(p.note === undefined ? {} : { note: p.note }),
    attachTo: p.attachTo === null ? null : { ...p.attachTo }, teamColor: p.teamColor, ignoreConditions: [...p.ignoreConditions], defaultState: p.defaultState,
    states: p.states.map(state), transitions: p.transitions.map(transition), procedural: null, recoil: null, trackMarks: null,
  });
  return { schema: 'gen.visual-states/1', id: doc.id, parts: doc.parts.map(part), shadow: { ...DEFAULT_SHADOW, size: [0, 0], offset: [0, 0] }, warnings: [...doc.warnings] };
}

/** The fields a v0 state and a v0 transition share, copied. */
function cloneBody(s: VisualStateV0 | VisualTransitionV0): Pick<VisualStateV0, 'model' | 'animations' | 'animationMode' | 'animationFlags' | 'speedRange' | 'hiddenNodes' | 'turrets'> {
  return {
    model: s.model, animations: s.animations.map((a) => ({ ...a })), animationMode: s.animationMode, animationFlags: [...s.animationFlags],
    speedRange: [s.speedRange[0], s.speedRange[1]], hiddenNodes: [...s.hiddenNodes], turrets: s.turrets.map((t) => ({ ...t })),
  };
}


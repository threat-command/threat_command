import { upgradeVisualStatesV0 } from '@threat-command/packs';
import type { AnimRefV0, FireBonesV1, TurretV0, VisualPartV0, VisualPartV1, VisualStateV0, VisualStatesV0, VisualStatesV1, VisualTransitionV0, WeaponSlotNameV1 } from '@threat-command/packs';
import type { ModelInfo } from '../contracts';
import { drawModuleBlock } from '../ini/drawModules';
import type { DrawModuleData, DrawStateData, TurretSource, WeaponBoneNames } from '../ini/drawModules';
import { buildProcedural, buildRecoil, buildShadow, buildTrackMarks, fieldsOfBlock, rendererOfSpecialDraw, specialNote } from './draw';
import type { Fields, LaserLookData, LocoLookData, StreamLookData } from './draw';

/*
 * Visual states (plan section 5.4): turns parsed draw modules plus the converted models' sub-object
 * tables into the pack's `gen.visual-states/0`, with every hide/show already expanded to final node names.
 */

export interface VisualStatesInput {
  /** unit id, e.g. 'zh.AmericaTankCrusader' */
  id: string;
  modules: readonly DrawModuleData[];
  /** lowercase model name to the converted model, undefined when the model could not be produced */
  models: (modelKey: string) => ModelInfo | undefined;
  /** lowercase clip name ('h.a') to its pack asset ('anims/a.glb'), undefined when no such animation exists */
  clips: (clip: string) => string | undefined;
}

type Sub = ModelInfo['subObjects'][number];

/** `RenderObjClass::Get_Sub_Object_By_Name`: the full name first, then the part after the dot; case-insensitive. */
export function findSubObject(subs: readonly Sub[], name: string): number {
  const n = name.toLowerCase();
  let i = subs.findIndex((s) => s.fullName.toLowerCase() === n);
  if (i < 0) i = subs.findIndex((s) => s.name.toLowerCase() === n);
  return i;
}

/** `doHideShowBoneSubObjs`'s test: walk up from `bone` until bone 0; true if `ancestor` is met on the way. */
function isBelow(bones: ModelInfo['bones'], bone: number, ancestor: number): boolean {
  let p = bone;
  while (p !== 0) {
    const b = bones[p];
    if (!b) return false;
    p = b.parent;
    if (p === ancestor) return true;
    if (p < 0) return false;
  }
  return false;
}

/**
 * Final hidden sub-object node names for one state: hidden-by-default sub-objects, then the state's
 * hide/show list in order (each entry also applies to every sub-object on a bone below the matched
 * one). Box sub-objects are left out: the converter never writes them into the glb, so they are never
 * rendered and have no node to hide. Sorted, without duplicates.
 */
export function expandHiddenNodes(
  info: ModelInfo,
  hideShow: readonly { name: string; hide: boolean }[],
  warn: (w: string) => void,
  extraHidden: readonly string[] = [],
): string[] {
  const subs = info.subObjects;
  const hidden = new Set<number>();
  subs.forEach((s, i) => {
    if (s.hiddenByDefault) hidden.add(i);
  });
  for (const entry of hideShow) {
    const at = findSubObject(subs, entry.name);
    if (at < 0) {
      warn(`missing-subobject:${entry.name}`);
      continue;
    }
    const targets = [at];
    const matchedBone = subs[at]!.bone;
    subs.forEach((s, i) => {
      if (i !== at && isBelow(info.bones, s.bone, matchedBone)) targets.push(i);
    });
    for (const t of targets) {
      if (entry.hide) hidden.add(t);
      else hidden.delete(t);
    }
  }
  const shown = [...hidden].filter((i) => subs[i]!.kind !== 'box');
  return [...new Set([...shown.map((i) => subs[i]!.node), ...extraHidden])].sort();
}

/**
 * Pristine-bone lookup of `doSingleBoneName`: bones named `<name>`, `<name>01`.. (the numbered run stops at the
 * first gap); only when none of those is a bone, sub-objects of those names instead. Returns lowercase key to
 * bone index (0, the root, counts as not found by the callers).
 */
function pristineBones(info: ModelInfo, name: string): Map<string, number> {
  const out = new Map<string, number>();
  const bone = (n: string): number => info.bones.findIndex((b, i) => i > 0 && b.name.toLowerCase() === n);
  const sub = (n: string): number => {
    const at = findSubObject(info.subObjects, n);
    return at < 0 ? -1 : info.subObjects[at]!.bone;
  };
  for (const look of [bone, sub]) {
    const direct = look(name);
    if (direct >= 0) out.set(name, direct);
    let any = direct >= 0;
    for (let i = 1; i <= 99; i++) {
      const n = `${name}${String(i).padStart(2, '0')}`;
      const at = look(n);
      if (at < 0) break;
      out.set(n, at);
      any = true;
    }
    if (any) break;
  }
  return out;
}

/**
 * Nodes of the muzzle-flash sub-objects of one state, as `validateWeaponBarrelInfo` finds them: per weapon slot,
 * probe `<name>01`..`<name>99` and stop at the first index where none of the recoil, muzzle-flash, fire-FX and
 * launch bones exists; with nothing found try the unadorned name. The engine hides the first sub-object on each
 * muzzle-flash bone (`Get_Sub_Object_On_Bone(0, bone)`) on every state change.
 */
export function muzzleFlashNodes(info: ModelInfo, slots: readonly WeaponBoneNames[]): string[] {
  const nodes: string[] = [];
  const hideOnBone = (bone: number): void => {
    if (bone <= 0) return;
    const s = info.subObjects.find((x) => x.bone === bone);
    if (s) nodes.push(s.node);
  };
  for (const slot of slots) {
    const { fireFx, recoil, muzzleFlash, launch } = slot;
    if (fireFx === null && recoil === null && muzzleFlash === null && launch === null) continue;
    const maps = new Map<string, Map<string, number>>();
    for (const n of [fireFx, recoil, muzzleFlash, launch]) if (n !== null) maps.set(n, pristineBones(info, n));
    const at = (n: string | null, key: string): number => (n === null ? 0 : (maps.get(n)?.get(key) ?? 0));
    let found = 0;
    for (let i = 1; i <= 99; i++) {
      const suffix = String(i).padStart(2, '0');
      const mf = muzzleFlash === null ? 0 : at(muzzleFlash, `${muzzleFlash}${suffix}`);
      const others = [recoil, fireFx, launch].some((n) => n !== null && at(n, `${n}${suffix}`) !== 0);
      if (mf === 0 && !others) break;
      found++;
      hideOnBone(mf);
    }
    if (found === 0 && muzzleFlash !== null) hideOnBone(at(muzzleFlash, muzzleFlash));
  }
  return nodes;
}

/**
 * Headlight sub-objects, as `W3DModelDraw::hideAllHeadlights`: every sub-object whose full name contains
 * "HEADLIGHT" is hidden unless the model condition includes NIGHT, after the state's own hide/show. A state
 * shows them only when every one of its condition sets includes night; a static view is daytime.
 */
export function headlightNodes(info: ModelInfo, conditions: readonly (readonly string[])[]): string[] {
  if (conditions.length > 0 && conditions.every((c) => c.includes('night'))) return [];
  return info.subObjects.filter((s) => s.kind !== 'box' && s.fullName.includes('HEADLIGHT')).map((s) => s.node);
}

function boneNode(info: ModelInfo | undefined, bone: string | null, warn: (w: string) => void): string | null {
  if (bone === null || info === undefined) return null;
  const b = info.bones.find((x) => x.name.toLowerCase() === bone);
  if (!b) {
    warn(`missing-bone:${bone}`);
    return null;
  }
  return b.node;
}

export function buildVisualStates(input: VisualStatesInput): VisualStatesV0 {
  const warnings: string[] = [];
  const warn = (w: string): void => {
    if (!warnings.includes(w)) warnings.push(w);
  };

  const keys: string[] = [];
  const defaultInfos: (ModelInfo | undefined)[] = [];

  const buildState = (s: DrawStateData): { state: Omit<VisualStateV0, 'conditions' | 'transitionKey' | 'finishKey'>; info: ModelInfo | undefined } => {
    let info: ModelInfo | undefined;
    let model: string | null = null;
    if (s.model !== null) {
      info = input.models(s.model);
      if (info) model = info.asset;
      else warn(`missing-model:${s.model}`);
    }
    const animations: AnimRefV0[] = s.animations.map((a) => {
      const asset = input.clips(a.name) ?? null;
      if (asset === null) warn(`missing-animation:${a.name}`);
      return { asset, clip: a.name, idle: a.idle, distanceCovered: a.distanceCovered };
    });
    const turrets: TurretV0[] = s.turrets.map((t: TurretSource) => ({
      slot: t.slot,
      yawNode: boneNode(info, t.yawBone, warn),
      pitchNode: boneNode(info, t.pitchBone, warn),
      artYawDeg: t.artYawDeg,
      artPitchDeg: t.artPitchDeg,
    }));
    return {
      info,
      state: {
        model,
        animations,
        animationMode: s.mode,
        animationFlags: [...s.flags],
        speedRange: [s.speedRange[0], s.speedRange[1]],
        hiddenNodes: info
          ? expandHiddenNodes(info, s.hideShow, warn, [...muzzleFlashNodes(info, s.weaponBones), ...headlightNodes(info, s.conditions)])
          : [],
        turrets,
      },
    };
  };

  const parts: VisualPartV0[] = input.modules.map((m, index) => {
    let key = m.tag === '' ? `${m.type}#${index}` : m.tag;
    if (keys.includes(key)) key = `${key}#${index}`;
    keys.push(key);
    for (const d of m.diagnostics) warn(`${d.code}: ${d.message}`);

    const states: VisualStateV0[] = m.states.map((s) => {
      const { state } = buildState(s);
      return { conditions: s.conditions.map((c) => [...c]), ...state, transitionKey: s.transitionKey, finishKey: s.finishKey };
    });
    const transitions: VisualTransitionV0[] = m.transitions.map((t) => ({ ...buildState(t).state, fromKey: t.from, toKey: t.to }));
    defaultInfos.push(m.defaultIndex >= 0 && m.states[m.defaultIndex] ? buildState(m.states[m.defaultIndex]!).info : undefined);

    const part: VisualPartV0 = {
      key,
      renderer: m.renderer,
      attachTo: null,
      teamColor: m.okToChangeModelColor,
      ignoreConditions: [...m.ignoreConditions],
      // The pack format says 0 for a part without states (docs/formats/visual-states.md); the parser uses -1.
      defaultState: Math.max(0, m.defaultIndex),
      states,
      transitions,
    };
    if (m.renderer === 'unsupported') part.note = `draw module ${m.type} is not supported`;
    return part;
  });

  // AttachToBoneInAnotherModule: the owner is the first OTHER part whose default model has that bone.
  input.modules.forEach((m, i) => {
    const bone = m.attachToBoneInAnotherModule;
    if (bone === null) return;
    for (let j = 0; j < parts.length; j++) {
      if (j === i) continue;
      const node = boneNode(defaultInfos[j], bone, () => undefined);
      if (node !== null) {
        parts[i]!.attachTo = { part: parts[j]!.key, bone: node };
        return;
      }
    }
    warn(`missing-attach-bone:${bone}`);
  });

  return { schema: 'gen.visual-states/0', id: input.id, parts, warnings };
}

// ---- gen.visual-states/1 (Look milestone WP-B; docs/formats/visual-states-v1.md) ----

/** What a unit's first model part carries in its `note` beyond the schema: the chassis presentation of its locomotor and the laser looks of its weapons (JSON `PartNote`, v1). */
export interface PartExtras {
  loco?: LocoLookData;
  /** Laser look by weapon name (as the INI writes it) for the weapons of the unit that draw a laser. */
  weaponLasers?: Record<string, LaserLookData & { object: string }>;
  /** Stream look by weapon name for the weapons that fire a projectile stream (the Dragon tank's flame, the toxin sprayers). */
  weaponStreams?: Record<string, StreamLookData & { object: string }>;
}

export interface VisualStatesV1Input extends VisualStatesInput {
  /** The object's resolved fields (lowercase key to the values joined): `Shadow`, `ShadowSizeX`, `Geometry`, ... Absent: no shadow. */
  objectFields?: Fields;
  extras?: PartExtras;
}

const SLOT_NAMES: readonly WeaponSlotNameV1[] = ['primary', 'secondary', 'tertiary'];

/** The `fireBones` of a state: one entry per weapon slot that names any bone (WeaponFireFXBone, WeaponLaunchBone, WeaponMuzzleFlash, WeaponRecoilBone, WeaponHideShowBone), lowercase names. */
export function fireBonesOf(s: Pick<DrawStateData, 'weaponBones' | 'weaponHideShow'>): FireBonesV1[] {
  const out: FireBonesV1[] = [];
  s.weaponBones.forEach((w, i) => {
    const hs = s.weaponHideShow[i] ?? null;
    if (w.fireFx === null && w.launch === null && w.muzzleFlash === null && w.recoil === null && hs === null) return;
    out.push({ slot: SLOT_NAMES[i] as WeaponSlotNameV1, fxBone: w.fireFx, launchBone: w.launch, muzzleFlash: w.muzzleFlash, recoilBone: w.recoil, hideShowBone: hs });
  });
  return out;
}

/**
 * The v1 document of a unit: the v0 builder's output with every v0 field kept, plus `particles`, `fireBones` and `waitForFinish` per state and transition, the real renderer of the
 * special draws, `procedural`, `recoil` and `trackMarks` per model part, and the object's `shadow`. A module that is none of those is exactly what v0 said.
 */
export function buildVisualStatesV1(input: VisualStatesV1Input): VisualStatesV1 {
  const v0 = buildVisualStates(input);
  const doc = upgradeVisualStatesV0(v0);
  const special = new Set<string>();
  input.modules.forEach((m, mi) => {
    const part = doc.parts[mi] as VisualPartV1;
    const block = drawModuleBlock(m);
    const fields: Fields = block === undefined ? new Map() : fieldsOfBlock(block);
    m.states.forEach((s, i) => {
      const st = part.states[i];
      if (st === undefined) return;
      st.particles = s.particleBones.map((p) => ({ ...p }));
      st.fireBones = fireBonesOf(s);
      st.waitForFinish = s.finishKey !== null;
    });
    m.transitions.forEach((t, i) => {
      const tr = part.transitions[i];
      if (tr === undefined) return;
      tr.particles = t.particleBones.map((p) => ({ ...p }));
      tr.fireBones = fireBonesOf(t);
    });
    if (m.renderer === 'unsupported') {
      const r = rendererOfSpecialDraw(m.type);
      if (r !== null) {
        part.renderer = r;
        const note = specialNote(m.type, fields);
        if (note === null) delete part.note; else part.note = note;
        special.add(m.type);
      }
    } else if (m.renderer === 'model') {
      part.procedural = buildProcedural(m.type, fields);
      if ([...m.states, ...m.transitions].some((s) => s.weaponBones.some((w) => w.recoil !== null))) part.recoil = buildRecoil(fields);
      part.trackMarks = buildTrackMarks(fields);
    }
  });
  doc.warnings = doc.warnings.filter((w) => ![...special].some((type) => w === `unsupported-draw: draw module ${type} is not supported`));
  if (input.objectFields !== undefined) doc.shadow = buildShadow(input.objectFields);
  const x = input.extras;
  if (x !== undefined && (x.loco !== undefined || x.weaponLasers !== undefined || x.weaponStreams !== undefined)) {
    const first = doc.parts.find((p) => p.renderer === 'model' && p.note === undefined);
    if (first !== undefined) first.note = JSON.stringify({ v: 1, ...(x.loco === undefined ? {} : { loco: x.loco }), ...(x.weaponLasers === undefined ? {} : { weaponLasers: x.weaponLasers }), ...(x.weaponStreams === undefined ? {} : { weaponStreams: x.weaponStreams }) });
  }
  return doc;
}

export type { VisualPartV0, VisualStatesV1 };

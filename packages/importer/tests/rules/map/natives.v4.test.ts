// gen.rules/4 natives outside the component table (Milestone 6b plan section 6 items 1 and 2, WP-D acceptance 1): the special-power view fields
// that left `unmapped` and the skin (M6b-D3), the faction purchase and shortcut sets, and the DeliverPayload creation-list step (M6b-D2).
import { describe, expect, it } from 'vitest';
import type { FactionEntryV4, ObjectCreationListEntryV4, SpecialPowerEntryV4 } from '@threat-command/packs';
import { runMapper } from './helpers';

const IDS = {
  object: ['AmericaJetA10Thunderbolt', 'A10Missile', 'Ranger', 'CarpetBomb', 'AmericaParachute'],
  weapon: ['A10MissileWeapon'],
  commandSet: ['CS_Rank1', 'CS_Rank3', 'CS_Rank8', 'CS_Shortcut'],
  science: ['SCIENCE_A'],
};

describe('special powers at gen.rules/4', () => {
  const text = `SpecialPower SpecialPowerTest
    Enum = SPECIAL_DAISY_CUTTER
    ReloadTime = 240000
    RequiredScience = SCIENCE_A
    PublicTimer = Yes
    SharedSyncedTimer = No
    DetectionTime = 3000
    ViewObjectDuration = 30000
    ViewObjectRange = 250
    RadiusCursorRadius = 150
    ShortcutPower = Yes
    InitiateSound = Snd
  End`;
  it('maps the detection time, the view keys, the radius the AI targets with and the shortcut flag; only the sound is left in the skin', () => {
    const r = runMapper<SpecialPowerEntryV4>('specialPower', text, { ids: IDS, rulesSchema: 4 });
    expect(r.entry).toEqual({
      id: 'zh.SpecialPowerTest', power: 'daisyCutter', reloadMs: 240000, requiredScience: 'zh.SCIENCE_A', publicTimer: true, sharedSyncedTimer: false,
      detectionTimeMs: 3000, viewObjectDurationMs: 30000, viewObjectRange: 250, radiusCursorRadius: 150, shortcutPower: true, unmapped: [],
    });
    expect(r.skin).toEqual(['InitiateSound Snd']);
    expect(r.unaccounted).toEqual([]);
  });
  it('the defaults are zeros and false', () => {
    const r = runMapper<SpecialPowerEntryV4>('specialPower', 'SpecialPower P\nEnum = SPECIAL_DAISY_CUTTER\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.entry).toMatchObject({ detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false });
  });
  it('at gen.rules/3 the keys are still left over as before (the radius in the skin, the rest in unmapped)', () => {
    const r = runMapper<{ unmapped: unknown[]; radiusCursorRadius?: number }>('specialPower', text, { ids: IDS, rulesSchema: 3 });
    expect(r.entry.radiusCursorRadius).toBeUndefined();
    expect(r.entry.unmapped).toEqual(['DetectionTime 3000', 'ViewObjectDuration 30000', 'ViewObjectRange 250', 'ShortcutPower Yes']);
    expect(r.skin).toEqual(['RadiusCursorRadius 150', 'InitiateSound Snd']);
  });
});

describe('factions at gen.rules/4', () => {
  const text = `PlayerTemplate FactionAmerica
    Side = America
    PurchaseScienceCommandSetRank1 = CS_Rank1
    PurchaseScienceCommandSetRank3 = CS_Rank3
    PurchaseScienceCommandSetRank8 = CS_Rank8
    SpecialPowerShortcutCommandSet = CS_Shortcut
    SpecialPowerShortcutWinName = Win.wnd
    SpecialPowerShortcutButtonCount = 10
  End`;
  it('maps the three purchase sets (Rank8 is the rank-5 buys) and the shortcut set', () => {
    const r = runMapper<FactionEntryV4>('faction', text, { ids: IDS, rulesSchema: 4 });
    expect(r.entry.purchaseScienceSets).toEqual([{ rank: 1, commandSet: 'zh.CS_Rank1' }, { rank: 3, commandSet: 'zh.CS_Rank3' }, { rank: 5, commandSet: 'zh.CS_Rank8' }]);
    expect(r.entry.powerShortcutSet).toBe('zh.CS_Shortcut');
    expect(r.entry.unmapped).toEqual(['SpecialPowerShortcutWinName Win.wnd', 'SpecialPowerShortcutButtonCount 10']);
  });
  it('a side with no sets (the civilians) has none and no shortcut set', () => {
    const r = runMapper<FactionEntryV4>('faction', 'PlayerTemplate FactionCivilian\nSide = Civilian\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.entry.purchaseScienceSets).toEqual([]);
    expect(r.entry.powerShortcutSet).toBeNull();
  });
  it('at gen.rules/3 the sets are left in unmapped and the entry has no v4 fields', () => {
    const r = runMapper<{ unmapped: string[]; purchaseScienceSets?: unknown }>('faction', text, { ids: IDS, rulesSchema: 3 });
    expect(r.entry.purchaseScienceSets).toBeUndefined();
    expect(r.entry.unmapped).toContain('PurchaseScienceCommandSetRank8 CS_Rank8');
  });
  it('an unknown command set is an unresolved reference', () => {
    const r = runMapper<FactionEntryV4>('faction', 'PlayerTemplate F\nSide = X\nPurchaseScienceCommandSetRank1 = Nope\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.unresolved).toEqual([{ field: 'purchaseScienceSets', target: 'Nope' }]);
  });
});

describe('the DeliverPayload creation-list step', () => {
  const a10 = `ObjectCreationList SUPERWEAPON_A10
    DeliverPayload
      Transport = AmericaJetA10Thunderbolt
      StartAtPreferredHeight = Yes
      StartAtMaxSpeed = Yes
      FormationSize = 2
      FormationSpacing = 35.0
      WeaponConvergenceFactor = 0.5
      WeaponErrorRadius = 100
      DelayDeliveryMax = 3000
      Payload = Ranger 3
      Payload = CarpetBomb
      DeliveryDistance = 450
      PreOpenDistance = 160
      MaxAttempts = 4
      DropDelay = 500
      DropOffset = X:0 Y:0 Z:-10
      DropVariance = X:20 Y:30 Z:0
      InheritTransportVelocity = Yes
      ExitPitchRate = 30
      ParachuteDirectly = Yes
      VisibleItemsDroppedPerInterval = 2
      VisibleNumBones = 6
      VisiblePayloadTemplateName = A10Missile
      VisiblePayloadWeaponTemplate = A10MissileWeapon
      SelfDestructObject = Yes
      FireWeapon = Yes
      DiveStartDistance = 500
      DiveEndDistance = 300
      StrafingWeaponSlot = PRIMARY
      StrafeLength = 450
      PutInContainer = AmericaParachute
      DeliveryDecalRadius = 100
      VisibleDropBoneBaseName = WeaponA
      VisibleSubObjectBaseName = Missile
      StrafeWeaponFX = FX_Strafe
      DeliveryDecal
        Texture = SCCNuke
      End
    End
  End`;
  it('maps every key of the nugget to a step field, keeps the decal and the visible-object names in the skin and loses nothing', () => {
    const r = runMapper<ObjectCreationListEntryV4>('objectCreationList', a10, { ids: IDS, rulesSchema: 4 });
    expect(r.entry.steps).toEqual([{
      kind: 'deliverPayload', transport: 'zh.AmericaJetA10Thunderbolt', startAtPreferredHeight: true, startAtMaxSpeed: true, formationSize: 2, formationSpacing: 35,
      weaponConvergenceFactor: 0.5, weaponErrorRadius: 100, delayDeliveryMaxMs: 3000, payload: [{ object: 'zh.Ranger', count: 3 }, { object: 'zh.CarpetBomb', count: 1 }],
      deliveryDistance: 450, preOpenDistance: 160, maxAttempts: 4, dropDelayMs: 500, dropOffset: { x: 0, y: 0, z: -10 }, dropVariance: { x: 20, y: 30, z: 0 },
      inheritTransportVelocity: true, exitPitchRateDegPerSec: 30, parachuteDirectly: true, visibleItemsDroppedPerInterval: 2, visibleNumBones: 6,
      visiblePayloadTemplateName: 'zh.A10Missile', visiblePayloadWeaponTemplate: 'zh.A10MissileWeapon', selfDestructObject: true, fireWeapon: true, diveStartDistance: 500,
      diveEndDistance: 300, strafingWeaponSlot: 'primary', strafeLength: 450, putInContainer: 'zh.AmericaParachute',
    }]);
    expect(r.entry.unmapped).toEqual([]);
    expect(r.skin).toEqual([{
      block: 'DeliverPayload',
      entries: ['DeliveryDecalRadius 100', 'VisibleDropBoneBaseName WeaponA', 'VisibleSubObjectBaseName Missile', 'StrafeWeaponFX FX_Strafe', { block: 'DeliveryDecal', entries: ['Texture SCCNuke'] }],
    }]);
    expect(r.unaccounted).toEqual([]);
  });
  it('the nugget constructor defaults: preferred height, no max speed, one plane 25 apart, one attempt', () => {
    const r = runMapper<ObjectCreationListEntryV4>('objectCreationList', 'ObjectCreationList O\nDeliverPayload\nTransport = AmericaJetA10Thunderbolt\nEnd\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.entry.steps[0]).toMatchObject({
      kind: 'deliverPayload', startAtPreferredHeight: true, startAtMaxSpeed: false, formationSize: 1, formationSpacing: 25, weaponConvergenceFactor: 0, weaponErrorRadius: 0,
      delayDeliveryMaxMs: 0, payload: [], maxAttempts: 1, deliveryDistance: 0, strafingWeaponSlot: null, putInContainer: null,
    });
  });
  it('steps stay in source order next to the other nuggets', () => {
    const r = runMapper<ObjectCreationListEntryV4>('objectCreationList', 'ObjectCreationList O\nFireWeapon\nWeapon = A10MissileWeapon\nEnd\nDeliverPayload\nTransport = Ranger\nEnd\nCreateObject\nObjectNames = Ranger\nEnd\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.entry.steps.map((s) => s.kind)).toEqual(['fireWeapon', 'deliverPayload', 'createObject']);
  });
  it('at gen.rules/3 the whole nugget is still left in unmapped (older packs migrate from it)', () => {
    const r = runMapper<ObjectCreationListEntryV4>('objectCreationList', a10, { ids: IDS, rulesSchema: 3 });
    expect(r.entry.steps).toEqual([]);
    expect((r.entry.unmapped[0] as { block: string }).block).toBe('DeliverPayload');
  });
  it('a dead transport warns and maps to null', () => {
    const r = runMapper<ObjectCreationListEntryV4>('objectCreationList', 'ObjectCreationList O\nDeliverPayload\nTransport = NoSuchJet\nEnd\nEnd', { ids: IDS, rulesSchema: 4 });
    expect(r.entry.steps[0]).toMatchObject({ transport: null });
    expect(r.diags.filter((d) => d.code === 'dead-ref')).toHaveLength(1);
  });
});

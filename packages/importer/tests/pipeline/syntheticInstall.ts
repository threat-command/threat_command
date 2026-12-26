/**
 * A synthetic Zero Hour install, built entirely in code (no EA data).
 *
 *   Zero Hour dir
 *     INIZH.big              Default/Object.ini, PlayerTemplate.ini, Object/Units.ini (4 units), Crate.ini (a CrateData and a
 *                            crate Object without a Draw), and the rules stores: Weapon, Armor, Locomotor, Upgrade (+ Default),
 *                            SpecialPower, Science, CommandSet, CommandButton, ObjectCreationList
 *     W3DZH.big              uvtank (with an animation), uvbare (texture that does not exist), shared (ZH copy), uvjeep (plain copy)
 *     W3DEnglishZH.big       a LOCALIZED uvjeep, which the game loads instead of the plain one
 *     TexturesZH.big         zhtex, shzh, jeeploc (DXT1 DDS)
 *     !mod.big               a mod: one more unit and its model (the stock profile must ignore it)
 *     ZH_Generals/
 *       W3D.big              shared (base copy, shadowed by W3DZH.big)
 *       Textures.big         shbase
 */
import { buildDds, dxtColourBlock, rgb565, simpleModelFile } from '@threat-command/formats/testing';
import { big } from '../helpers/memoryDirectory';
import type { MemoryTree } from '../helpers/memoryDirectory';

const dds = (r: number, g: number, b: number): Uint8Array =>
  buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(rgb565(r, g, b), rgb565(0, 0, 0), new Array<number>(16).fill(0)) });

const unit = (name: string, model: string, animation?: string, extra = ''): string => `
Object ${name}
  Side = America
  EditorSorting = VEHICLE
  KindOf = VEHICLE
${extra}  Draw = W3DModelDraw ModuleTag_01
    DefaultConditionState
      Model = ${model}
${animation ? `      Animation = ${animation}\n      AnimationMode = LOOP\n` : ''}    End
  End
End
`;

/** Lines that give UvTank something for the rules phase: cost, a body, a weapon set, an armour set with DamageFX. */
const TANK_RULES = `  BuildCost = 700
  BuildTime = 12.5
  VoiceSelect = TankSelect
  Body = ActiveBody ModuleTag_Body
    MaxHealth = 480.0
    InitialHealth = 480.0
  End
  Behavior = AIUpdateInterface ModuleTag_AI
  End
  Locomotor = SET_NORMAL TankLoco
  WeaponSet
    Conditions = None
    Weapon = PRIMARY TankGun
  End
  ArmorSet
    Conditions = None
    Armor = TankArmor
    DamageFX = TankDamageFX
  End
`;

export const DEFAULT_OBJECT_INI = `Object DefaultThingTemplate
  Side = Civilian
  EditorSorting = NONE
  KindOf = NONE
  BuildCost = 0
  BuildTime = 1
  Body = InactiveBody ModuleTag_DefaultInactiveBody
  End
  Behavior = DestroyDie ModuleTag_DefaultDestroyDie
  End
End
`;

/** The rules stores of the synthetic install, one small file each (no Zero Hour data). */
export const RULES_INI: Readonly<Record<string, string>> = {
  'Data\\INI\\Weapon.ini': 'Weapon TankGun\n  PrimaryDamage = 40.0\n  AttackRange = 150.0\n  DelayBetweenShots = 1000\n  FireSound = TankFire\nEnd\n',
  'Data\\INI\\Armor.ini': 'Armor TankArmor\n  Armor = DEFAULT 100%\n  Armor = FLAME 150%\nEnd\n',
  'Data\\INI\\Locomotor.ini': 'Locomotor TankLoco\n  Surfaces = GROUND\n  Speed = 30.0\nEnd\n',
  'Data\\INI\\Default\\Upgrade.ini': 'Upgrade DefaultUpgrade\n  Type = PLAYER\n  BuildTime = 5.0\n  BuildCost = 500\nEnd\n',
  'Data\\INI\\Upgrade.ini': 'Upgrade Upgrade_TankPlating\n  BuildCost = 250\n  ButtonImage = PlatingImage\nEnd\n',
  'Data\\INI\\SpecialPower.ini': 'SpecialPower SuperBoom\n  Enum = SPECIAL_BOOM\n  ReloadTime = 240000\nEnd\n',
  'Data\\INI\\Science.ini': 'Science SCIENCE_Plating\n  SciencePurchasePointCost = 1\n  IsGrantable = No\nEnd\n',
  'Data\\INI\\ObjectCreationList.ini': 'ObjectCreationList OCL_Boom\n  CreateDebris\n    ModelNames = BoomDebris\n  End\nEnd\n',
  'Data\\INI\\CommandSet.ini': 'CommandSet UvTankCommandSet\n  1 = Command_BuildTank\nEnd\n',
  'Data\\INI\\CommandButton.ini': 'CommandButton Command_BuildTank\n  Command = UNIT_BUILD\n  Object = UvTank\n  TextLabel = CONTROLBAR:BuildTank\nEnd\n',
  'Data\\INI\\Crate.ini': 'CrateData SalvageCrateData\n  CreationChance = 0.5\nEnd\nObject SalvageCrate\n  Side = Civilian\n  KindOf = CRATE\n  Body = InactiveBody ModuleTag_CrateBody\n  End\nEnd\n',
};

export const PLAYER_TEMPLATES = `
PlayerTemplate FactionCivilian
  Side = Civilian
  PlayableSide = No
End
PlayerTemplate FactionAmerica
  Side = America
  BaseSide = USA
  PlayableSide = Yes
End
`;

export function installTree(): MemoryTree {
  return {
    'INIZH.big': big({
      'Data\\INI\\Default\\Object.ini': DEFAULT_OBJECT_INI,
      ...RULES_INI,
      'Data\\INI\\PlayerTemplate.ini': PLAYER_TEMPLATES,
      'Data\\INI\\Object\\Units.ini': [
        unit('UvTank', 'UvTank', 'UVTANK_SKL.UVTANK', TANK_RULES),
        unit('UvBare', 'UvBare'),
        unit('UvShared', 'Shared'),
        unit('UvJeep', 'UvJeep'),
      ].join(''),
    }),
    'W3DZH.big': big({
      'Art\\W3D\\UvTank.W3D': simpleModelFile('uvtank', { textureName: 'ZHTEX.TGA', withAnimation: true }),
      'Art\\W3D\\UvBare.W3D': simpleModelFile('uvbare', { textureName: 'NOPE.TGA' }),
      'Art\\W3D\\Shared.W3D': simpleModelFile('shared', { textureName: 'SHZH.TGA' }),
      'Art\\W3D\\UvJeep.W3D': simpleModelFile('uvjeep', { textureName: 'PLAINJEEP.TGA' }),
    }),
    'W3DEnglishZH.big': big({
      'Data\\English\\Art\\W3D\\UvJeep.W3D': simpleModelFile('uvjeep', { textureName: 'JEEPLOC.TGA' }),
    }),
    'TexturesZH.big': big({
      'Art\\Textures\\ZhTex.dds': dds(255, 0, 0),
      'Art\\Textures\\ShZh.dds': dds(0, 255, 0),
      'Art\\Textures\\JeepLoc.dds': dds(0, 0, 255),
      'Art\\Textures\\PlainJeep.dds': dds(255, 255, 0),
    }),
    '!mod.big': big({
      'Data\\INI\\Object\\Mod.ini': unit('ModUnit', 'ModModel'),
      'Art\\W3D\\ModModel.W3D': simpleModelFile('modmodel', { textureName: 'ZHTEX.TGA' }),
    }),
    ZH_Generals: {
      'W3D.big': big({ 'Art\\W3D\\Shared.W3D': simpleModelFile('shared', { textureName: 'SHBASE.TGA' }) }),
      'Textures.big': big({ 'Art\\Textures\\ShBase.dds': dds(255, 0, 255) }),
    },
  };
}

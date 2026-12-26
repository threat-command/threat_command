// Typed sample documents of the Look milestone schemas. Each sample is declared with its interface, so the interface and the validator table cannot drift apart without
// a type error here or a failing validation in tests/lookSchemas.test.ts. Synthetic: no Zero Hour data.
import type {
  AudioLinksV0, DamageFxV0, EnvironmentV0, FxListsV0, LodV0, MapLookV0, MapLookV1, MusicV0, ObjectFxV0, ParticlesV0, UiFontsV0, UiLayoutV0, UiSchemesV0, VisualStatesV0,
  VisualStatesV1, WeatherSnowV0,
} from '../src';

const r = (a: number, b: number): [number, number] => [a, b];

export const particles = (): ParticlesV0 => ({
  schema: 'gen.particles/0',
  systems: [
    {
      id: 'GenericSmoke', priority: 'weaponExplosion', oneShot: false, blend: 'alpha', kind: 'particle', particleName: 'EXSmokNew1.tga', texture: 'textures/exsoknew1.png',
      angleZ: r(0, 0.25), angularRateZ: r(-0.01, 0.01), angularDamping: r(0.99, 0.99), velocityDamping: r(0.99, 0.98), lifetime: r(60, 60), systemLifetime: 0,
      size: r(5, 5), startSizeRate: r(0, 0), sizeRate: r(3, 3), sizeRateDamping: r(0.95, 0.95), colorScale: r(0, 0), burstDelay: r(40, 40), burstCount: r(0, 2), initialDelay: r(20, 20),
      gravity: 0.01, drift: [0, 0, 0],
      alphaKeys: [{ range: r(0, 0), frame: 0 }, { range: r(1, 1), frame: 5 }, { range: r(0, 0), frame: 60 }],
      colorKeys: [{ rgb: [255, 255, 255], frame: 0 }],
      velocity: { kind: 'outward', speed: r(0, 0), otherSpeed: r(0, 0) },
      volume: { kind: 'sphere', radius: 4 },
      hollow: false, groundAligned: false, emitAboveGroundOnly: false, particleUpTowardsEmitter: false,
      slaveSystem: 'SmokeSlave', slaveOffset: [0, 0, 1], attachedSystem: null,
      wind: { motion: 'unused', angleChange: r(0.149924, 0.449946), pingPongStart: r(0, 0.785398), pingPongEnd: r(5.497787, 6.283185) },
    },
    {
      id: 'SmokeSlave', priority: 'constant', oneShot: true, blend: 'additive', kind: 'streak', particleName: 'EXContrail.tga', texture: null,
      angleZ: r(0, 0), angularRateZ: r(0, 0), angularDamping: r(0, 0), velocityDamping: r(0.93, 0.94), lifetime: r(75, 75), systemLifetime: 30,
      size: r(0.1, 0.2), startSizeRate: r(0, 0), sizeRate: r(0.03, 0.3), sizeRateDamping: r(0.85, 0.9), colorScale: r(0, 0), burstDelay: r(3, 3), burstCount: r(1, 1), initialDelay: r(0, 0),
      gravity: 0, drift: [0, 0, -0.2],
      alphaKeys: [], colorKeys: [],
      velocity: { kind: 'ortho', x: r(-2, -2), y: r(0, 0), z: r(0, 0) },
      volume: { kind: 'line', start: [0, 0, 0], end: [10, 0, 0] },
      hollow: true, groundAligned: true, emitAboveGroundOnly: true, particleUpTowardsEmitter: true,
      slaveSystem: null, slaveOffset: [0, 0, 0], attachedSystem: 'GenericSmoke',
      wind: { motion: 'pingPong', angleChange: r(0, 0), pingPongStart: r(0, 0), pingPongEnd: r(0, 0) },
    },
  ],
});

export const fxLists = (): FxListsV0 => ({
  schema: 'gen.fx/0',
  lists: [{
    id: 'FX_Test',
    nuggets: [
      {
        type: 'particles', system: 'GenericSmoke', count: 2, offset: [0, 0, 5], radius: r(0, 4), height: r(0, 0), delay: r(0, 10), rotate: [0, 0, 1.5],
        orientToObject: true, ricochet: false, attachToObject: false, createAtGroundHeight: true, useCallersRadius: false,
      },
      { type: 'sound', event: 'ExplosionLarge' },
      { type: 'viewShake', shake: 'cineExtreme' },
      { type: 'lightPulse', color: [255, 128, 0], radius: 60, radiusAsPercentOfObjectSize: 0, increaseTicks: 3, decreaseTicks: 12 },
      { type: 'terrainScorch', scorch: 'random', radius: 15 },
      { type: 'tracer', tracer: 'GenericTracer', bone: 'MUZZLE', speed: 4, decayAt: 0.5, length: 20, width: 0.5, color: [255, 255, 200], probability: 0.4 },
      { type: 'rayEffect', name: 'Ray', primaryOffset: [0, 0, 0], secondaryOffset: [1, 1, 1] },
      { type: 'fxAtBone', fx: 'FX_Other', bone: 'Fire01', orientToBone: true },
    ],
  }],
});

export const damageFx = (): DamageFxV0 => ({
  schema: 'gen.damage-fx/0',
  templates: [{
    id: 'TankDamageFX',
    rows: [
      { veterancy: 'all', damageType: 'default', amountForMajor: 50, majorFx: 'FX_Major', minorFx: 'FX_Minor', throttleTicks: 9 },
      { veterancy: 'elite', damageType: 'FLAME', amountForMajor: null, majorFx: null, minorFx: null, throttleTicks: null },
    ],
  }],
});

export const objectFx = (): ObjectFxV0 => ({
  schema: 'gen.object-fx/0',
  weapons: [{
    weapon: 'zh.CrusaderTankGun',
    fireFx: { regular: 'WeaponFX_Gun', veteran: null, elite: 'WeaponFX_GunElite', heroic: null },
    projectileDetonationFx: { regular: 'WeaponFX_Boom', veteran: null, elite: null, heroic: null },
    projectileExhaust: { regular: null, veteran: null, elite: null, heroic: null },
    projectile: false, weaponSpeed: 0, damageRadius: 0,
  }],
  objects: [{
    object: 'zh.AmericaWarFactory',
    die: [{ key: 'ModuleTag_Die', fx: 'FX_Death', deathTypes: ['EXPLODED'], veterancyLevels: ['regular', 'veteran'], exemptStatus: [], requiredStatus: ['burned'], orientToObject: true }],
    transitions: [{
      key: 'ModuleTag_T', damageFxTypes: { all: true, include: [], exclude: ['WATER'] }, damageParticleTypes: { all: false, include: ['FLAME'], exclude: [] },
      effects: [{ state: 'reallyDamaged', kind: 'particles', index: 1, name: 'SmokeSmall', at: { bone: 'Smoke', randomBone: true, loc: null } }, { state: 'damaged', kind: 'fx', index: 1, name: 'FX_A', at: { bone: null, randomBone: false, loc: [0, 0, 0] } }],
    }],
    bones: [{
      key: 'ModuleTag_B', type: 'update', damageFxTypes: { all: true, include: [], exclude: [] }, damageParticleTypes: { all: true, include: [], exclude: [] },
      effects: [{ state: 'rubble', kind: 'ocl', index: 1, name: 'OCL_Rubble', bone: 'Fire02', onlyOnce: true, delayTicks: r(90, 90) }],
    }],
    fireBones: [{ slot: 'primary', bone: 'turretms' }],
    particleDraws: [{
      module: 'ModuleTag_01', ignoreConditions: [], defaultState: 0,
      states: [{ conditions: [[]], bones: [] }, { conditions: [['reallyDamaged']], bones: [{ bone: 'smoke01', system: 'SmokeSmall' }] }],
    }],
    slowDeath: [{
      key: 'ModuleTag_10', type: 'SlowDeathBehavior', deathTypes: ['normal', 'burned'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [], probability: 50, overkillBonusPerPercent: 0,
      destructionDelayTicks: 15, destructionDelayVarianceTicks: 3, initial: ['FX_A'], midpoint: [], final: ['FX_B', 'FX_C'],
    }],
    damageFx: [{ conditions: [], template: 'TankDamageFX' }],
    animatedParticleBones: true, sway: false,
    laser: { muzzleSystem: 'LaserFlare', targetSystem: null, punchThroughScalar: 0.5 },
  }],
  debris: [{
    ocl: 'zh.OCL_Debris',
    nuggets: [{
      models: ['avtankdebris01'], count: 2, mass: 5, disposition: ['sendItFlying', 'randomForce'], dispositionIntensity: 1, offset: [0, 0, 2],
      minForceMagnitude: 1, maxForceMagnitude: 3, minForcePitch: 0.1, maxForcePitch: 1.2, spinRate: 0.1, yawRate: 0, rollRate: 0, pitchRate: 0.2,
      minLifetime: 60, maxLifetime: 120, fadeIn: false, fadeOut: true, fadeTicks: 30, bounciness: 0.5, friction: 0.1,
      particleSystem: null, finalFx: 'FX_Final', bounceSound: null, shadow: 'SHADOW_DECAL',
    }],
  }],
});

const state: VisualStatesV0['parts'][number]['states'][number] = {
  conditions: [[]], model: 'models/avtank.glb', animations: [{ asset: 'anims/avtank_idle.glb', clip: 'avtank.idle', idle: true, distanceCovered: 0 }], animationMode: 'loop',
  animationFlags: [], speedRange: [1, 1], hiddenNodes: ['FLASH01', 'FLASH02'], transitionKey: null, finishKey: null,
  turrets: [{ slot: 'main', yawNode: 'TURRET', pitchNode: 'TURRETEL', artYawDeg: 0, artPitchDeg: 0 }],
};

/** A small v0 document with two parts, a transition and an unsupported part, to be upgraded. */
export const visualStatesV0 = (): VisualStatesV0 => ({
  schema: 'gen.visual-states/0',
  id: 'zh.AmericaTankTest',
  parts: [
    {
      key: 'ModuleTag_01', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0,
      states: [state, { ...state, conditions: [['reallyDamaged']], hiddenNodes: ['FLASH01'], finishKey: 'dead' }],
      transitions: [{ fromKey: 'a', toKey: 'b', model: 'models/avtank_t.glb', animations: [], animationMode: 'once', animationFlags: ['x'], speedRange: [0, 2], hiddenNodes: ['N'], turrets: [] }],
    },
    { key: 'ModuleTag_02', renderer: 'unsupported', note: 'W3DLaserDraw', attachTo: { part: 'ModuleTag_01', bone: 'BARREL' }, teamColor: false, ignoreConditions: ['night'], defaultState: 0, states: [], transitions: [] },
  ],
  warnings: ['note'],
});

export const visualStatesV1 = (): VisualStatesV1 => {
  const base = visualStatesV0();
  const part0 = base.parts[0]!;
  return {
    schema: 'gen.visual-states/1', id: base.id, warnings: [],
    shadow: { type: 'decal', size: [24, 30], offset: [0, 1], texture: 'textures/shadow.png' },
    parts: [{
      key: 'ModuleTag_01', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0,
      states: [{
        ...part0.states[0]!, particles: [{ bone: 'Smoke', system: 'SmokeSmall' }],
        fireBones: [{ slot: 'primary', fxBone: 'MUZZLE', launchBone: null, muzzleFlash: 'MUZZLEFX', recoilBone: 'BARREL', hideShowBone: null }], waitForFinish: true,
      }],
      transitions: [{ ...part0.transitions[0]!, particles: [], fireBones: [] }],
      procedural: {
        kind: 'tankTruck', overlord: false,
        tank: { treadRate: 0.5, treadDriveFraction: 0.3, treadPivotFraction: 0.6, treadDebrisLeft: 'TreadDust', treadDebrisRight: null },
        truck: {
          tires: [{ bone: 'Wheel01', role: 'frontLeft' }, { bone: 'Wheel02', role: 'midMidRight' }], rotationMultiplier: 0.2, powerslideRotationAddition: 0, rotationDamping: 0.9,
          dust: 'RocketBuggyDust', dirtSpray: null, powerslide: null, cab: { bone: 'Cab', factor: 1 }, trailer: null,
        },
      },
      recoil: { initialSpeed: 2, maxDistance: 5, damping: 0.8, settleSpeed: 0.1 },
      trackMarks: { texture: 'EXnkTrack.tga', asset: 'textures/exnktrack.png' },
    }, {
      key: 'ModuleTag_02', renderer: 'laser', note: 'W3DLaserDraw', attachTo: null, teamColor: false, ignoreConditions: [], defaultState: 0, states: [], transitions: [],
      procedural: null, recoil: null, trackMarks: null,
    }],
  };
};

export const snow = (): WeatherSnowV0 => ({
  enabled: true, texture: 'textures/exsnowflake.png', boxDimensions: 200, boxDensity: 1, frequencyScaleX: 0.0533, frequencyScaleY: 0.0275, amplitude: 5, velocity: 4,
  pointSize: 1, maxPointSize: 64, minPointSize: 0, pointSprites: true, quadSize: 0.5,
});

export const environment = (): EnvironmentV0 => ({
  schema: 'gen.environment/0', lighting: 'map', infantryLightScale: { morning: 1, afternoon: 1, evening: 2, night: 2 },
  skyBox: { enabled: true, model: 'models/new_skybox.glb', positionZ: -100, scale: 8.4, textureOverrides: { north: null, east: null, south: null, west: null, up: null, down: null } },
  clouds: { texture: 'textures/cloudmap.png', scrollPerSecond: [0.4, 0.2], offAtNight: true },
  lightMap: { texture: 'textures/noise0000.png' },
  water: { bubbles: 'textures/watersurfacebubbles.png', noise: 'textures/noise0000.png', alphaEdge: 'textures/twalphaedge.png', moon: 'textures/tsmoonlarg.png', caustics: ['textures/caust00.png', 'textures/caust01.png'] },
  snow: { ...snow(), enabled: false },
});

const preset = (id: 'low' | 'medium' | 'high', n: number): LodV0['presets'][number] => ({
  id, maxParticleCount: n, useShadowVolumes: id === 'high', useShadowDecals: id !== 'low', useCloudMap: id !== 'low', useLightMap: id !== 'low', showSoftWaterEdge: id !== 'low',
  maxTankTrackEdges: n / 5, maxTankTrackOpaqueEdges: n / 10, maxTankTrackFadeTicks: 150, useBuildupScaffolds: id !== 'low', useTreeSway: id !== 'low', useEmissiveNightMaterials: id !== 'low',
  textureReductionFactor: id === 'low' ? 1 : 0, sampleCount2d: 6, sampleCount3d: 24, streamCount: 2,
  minParticlePriority: 'weaponExplosion', minParticleSkipPriority: 'critical', particleSkipMask: 0, debrisSkipMask: 0,
});
export const lod = (): LodV0 => ({ schema: 'gen.lod/0', presets: [preset('low', 500), preset('medium', 1500), preset('high', 3000)], gameDataMaxParticleCount: 2500 });

const draw = (image: string | null): UiLayoutV0['windows'][number]['draw']['enabled'] =>
  Array.from({ length: 9 }, (_, i) => ({ image: i === 0 ? image : null, color: i === 0 ? ([255, 255, 255, 255] as [number, number, number, number]) : null, border: null }));
const emptyDraw = (): UiLayoutV0['windows'][number]['draw'] => ({ enabled: draw(null), disabled: draw(null), hilite: draw(null) });

/** A tiny control-bar-like layout: a root panel, a command button and a radar. */
export const uiLayout = (): UiLayoutV0 => ({
  schema: 'gen.ui-layout/0', id: 'controlbar', creationRes: [800, 600],
  windows: [
    {
      name: 'ControlBar.wnd:ControlBarParent', parent: null, role: null, gadget: 'user', mouseTrack: false, status: ['enabled', 'noInput'], rect: [0, 408, 800, 192],
      label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null, draw: emptyDraw(), data: null, headerTemplate: null,
    },
    {
      name: 'ControlBar.wnd:ButtonCommand01', parent: 0, role: 'commandButton[0]', gadget: 'button', mouseTrack: true, status: ['enabled', 'image'], rect: [10, 430, 54, 40],
      label: 'CONTROLBAR:Test', tooltip: 'TOOLTIP:Test', tooltipDelayMs: 500, font: { face: 'Arial', size: 12, bold: true },
      textColors: {
        enabled: { color: [255, 255, 255, 255], border: [0, 0, 0, 255] }, disabled: { color: [128, 128, 128, 255], border: null }, hilite: { color: [255, 255, 0, 255], border: null },
      },
      draw: { enabled: draw('SAPowerPlant'), disabled: draw(null), hilite: draw('SAPowerPlantH') }, data: null, headerTemplate: null,
    },
    {
      name: 'ControlBar.wnd:Radar', parent: 0, role: 'radar', gadget: 'user', mouseTrack: false, status: ['enabled'], rect: [660, 436, 130, 130],
      label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null, draw: emptyDraw(), data: null, headerTemplate: null,
    },
    {
      name: 'ControlBar.wnd:Speed', parent: 0, role: null, gadget: 'slider', mouseTrack: true, status: ['enabled'], rect: [100, 500, 100, 12],
      label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null, draw: emptyDraw(), data: { kind: 'slider', min: 0, max: 10 }, headerTemplate: null,
    },
    {
      name: 'ControlBar.wnd:List', parent: 0, role: null, gadget: 'list', mouseTrack: true, status: ['enabled'], rect: [300, 500, 100, 60],
      label: null, tooltip: null, tooltipDelayMs: null, font: null, textColors: null, draw: emptyDraw(),
      data: { kind: 'list', length: 8, autoScroll: false, scrollIfAtEnd: true, autoPurge: false, scrollBar: true, multiSelect: false, forceSelect: true, columns: 2, columnWidths: [50, 50] },
      headerTemplate: 'Small',
    },
  ],
});

export const uiSchemes = (): UiSchemesV0 => ({
  schema: 'gen.ui-schemes/0',
  schemes: [{
    id: 'America8x6', kind: 'controlBar', side: 'America', creationRes: [800, 600],
    images: [{ role: 'queueButton', image: 'SCBigButton' }, { role: 'rightHud', image: 'SALogo' }],
    colors: [{ role: 'commandBarBorder', rgba: [0, 21, 126, 255] }],
    buttons: [{ button: 'options', enabled: 'SAOptions', highlighted: 'SAOptionsH', pushed: 'SAOptionsP', disabled: 'SAOptionsI' }],
    rects: [{ role: 'money', rect: [360, 438, 79, 19] }],
    parts: [{ image: 'InGameUIAmericaBase', position: [0, 408], size: [800, 191], layer: 4 }],
  }, {
    id: 'MainMenu', kind: 'shellMenu', side: null, creationRes: [800, 600], images: [], colors: [], buttons: [], rects: [], parts: [],
  }],
});

export const uiFonts = (): UiFontsV0 => ({
  schema: 'gen.ui-fonts/0',
  fonts: [{ face: 'Arial', size: 12, bold: false, css: 'Arial, Helvetica, sans-serif' }, { face: 'Generals', size: 14, bold: true, css: '"Arial Narrow", Arial, sans-serif' }],
  resolutionFontAdjustment: 0.7, unicodeFont: 'Arial Unicode MS',
});

export const music = (): MusicV0 => ({
  schema: 'gen.music/0',
  tracks: [
    { id: 'Game_Silent', file: null, volume: 100, missing: false },
    { id: 'Game_USA_01', file: 'Data/Audio/Tracks/usa_01.mp3', volume: 100, missing: false },
    { id: 'Game_USA_02', file: 'Data/Audio/Tracks/usa_02.mp3', volume: 60, missing: true },
  ],
  programs: [{
    id: 'shell', groups: [{ name: 'Shell', active: true, scripts: [{ name: 'Skirmish', active: true, oneShot: false, conditions: [[{ kind: 'event', name: 'ShellSkirmishOpened' }]], actions: [{ kind: 'setTrack', track: 'Game_USA_01', fadeOut: true, fadeIn: true }], actionsIfFalse: [] }] }],
  }, {
    id: 'skirmish.usa',
    groups: [{
      name: 'USA Music', active: true,
      scripts: [
        {
          name: 'Start', active: true, oneShot: true,
          conditions: [[{ kind: 'skirmishPlayerFaction', faction: 'America' }]],
          actions: [{ kind: 'setTrack', track: 'Game_USA_01', fadeOut: false, fadeIn: true }, { kind: 'setCounter', counter: 'track', value: 1 }],
          actionsIfFalse: [],
        },
        {
          name: 'Gap', active: true, oneShot: false,
          conditions: [[{ kind: 'trackHasCompleted', track: 'Game_USA_01' }, { kind: 'counter', counter: 'track', comparison: 'eq', value: 1 }]],
          actions: [{ kind: 'setTrack', track: 'Game_Silent', fadeOut: true, fadeIn: false }, { kind: 'setTimer', timer: 'gap', milliseconds: 15000 }],
          actionsIfFalse: [{ kind: 'setVolume', volume: 80 }],
        },
        {
          name: 'Lost', active: true, oneShot: false,
          conditions: [[{ kind: 'playerLostObjectType', objectType: 'AmericaCommandCenter' }], [{ kind: 'playerHasObjectComparison', comparison: 'ge', count: 1, objectType: 'AmericaBarracks' }, { kind: 'timerExpired', timer: 'gap' }]],
          actions: [], actionsIfFalse: [],
        },
      ],
    }],
  }],
  screens: [{ side: 'America', loadTrack: 'Game_USA_01', scoreTrack: null }],
});

export const audioLinks = (): AudioLinksV0 => ({
  schema: 'gen.audio-links/0',
  objects: [{ object: 'zh.AmericaTankCrusader', voices: [{ key: 'select', event: 'CrusaderVoiceSelect' }, { key: 'move', event: 'CrusaderVoiceMove' }], sounds: [{ key: 'moveLoop', event: 'CrusaderMoveLoop' }], unitSpecific: [] }],
  weapons: [{ weapon: 'zh.CrusaderTankGun', fireSound: 'CrusaderWeapon', fireSoundLoopTicks: null }],
  upgrades: [{ upgrade: 'zh.Upgrade_X', researchSound: 'ResearchDone' }],
  powers: [{ power: 'zh.SuperweaponParticleUplinkCannon', initiateSound: 'Initiate', initiateAtLocationSound: null }],
});

export const mapLookV0 = (): MapLookV0 => {
  const light = { ambient: [0.5, 0.5, 0.5] as [number, number, number], diffuse: [1, 1, 1] as [number, number, number], direction: [0, 0, -1] as [number, number, number] };
  const set = { terrain: [light, light, light], objects: [light, light, light] };
  return {
    schema: 'gen.map-look/0', id: 'zh.test', cells: 'maps/test/cells.png', textures: [{ type: 'Grass', tilesAcross: 2 }], cliffUvs: [], timeOfDay: 'night',
    lighting: { morning: set, afternoon: set, evening: set, night: set }, shadowColor: '#7fa0a0a0',
    water: { minOpacity: 0.5, transparentDepth: 3, color: null, texture: null, additive: null }, playerColors: ['#ffffff'], macroTexture: 'textures/macro.png',
  };
};
export const mapLookV1 = (): MapLookV1 => ({ ...mapLookV0(), schema: 'gen.map-look/1', weather: snow() });

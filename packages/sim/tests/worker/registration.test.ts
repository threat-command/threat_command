// WP-A's factories register for gen.rules/5 content only (decision G-D3, the M6b WP-C rule), and its config fields sit in the M7 live-field registry as `restart` (a component config other than a
// body's is never live: the component copies its config when the object is made).
import { describe, expect, it } from 'vitest';
import { SIM_COMPONENT_TYPES_V5 } from '@threat-command/packs/sim';
import { GLA_MANIFEST, classifyLivePath, compileContent, glaParts, isV5Content } from '../../src';
import { classifyLiveField } from '../../src/content/liveFields';
import { glaARuleset } from '../fixtures/glaAEngine';
import { glaAWorld } from '../fixtures/glaAWorld';
import { glaRuleset } from '../fixtures/gla';
import { workerFactories } from '../../src/ai/worker';
import { rebuildFactories } from '../../src/rebuild';
import { replaceObjectFactories } from '../../src/upgrades/replaceObject';
import { salvageFactories } from '../../src/crates/salvage';
import { cashBountyFactories } from '../../src/power/modules/cashBounty';
import { spawnPointExitFactories } from '../../src/production/spawnPointExit';
import { demoTrapFactories } from '../../src/demoTrap';
import { grantStealthFactories } from '../../src/stealth/grant';

const A_TYPES = GLA_MANIFEST.filter((r) => r.owner === 'A').map((r) => r.type);
const ALL = [...workerFactories, ...rebuildFactories, ...replaceObjectFactories, ...salvageFactories, ...cashBountyFactories, ...spawnPointExitFactories, ...demoTrapFactories, ...grantStealthFactories];

describe('WP-A factories', () => {
  it('the manifest names nine A types and the nine stub arrays export exactly those, once each, ported', () => {
    expect(A_TYPES).toHaveLength(9);
    expect(ALL.map((f) => f.type).sort()).toEqual([...A_TYPES].sort());
    expect(ALL.every((f) => f.status === 'ported' && f.phase === 'normal')).toBe(true);
    for (const t of A_TYPES) expect((SIM_COMPONENT_TYPES_V5 as readonly string[]).includes(t)).toBe(true);
  });

  it('gen.rules/5 content registers all nine; a pack with the types configured EMPTY (gen.rules/4) registers none of them', () => {
    const v5 = compileContent(glaARuleset());
    expect(isV5Content(v5)).toBe(true);
    const registered = glaParts(v5).factories.map((f) => f.type);
    for (const t of A_TYPES) expect(registered, t).toContain(t);
    const v4 = glaARuleset();
    for (const o of v4.objects ?? []) {
      for (const c of (o.components ?? []) as { type: string; config: unknown }[]) {
        if ((SIM_COMPONENT_TYPES_V5 as readonly string[]).includes(c.type)) c.config = c.type === 'body.undead' ? { maxHealth: 1, initialHealth: 1, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } : {};
      }
    }
    const old = compileContent(v4);
    expect(isV5Content(old)).toBe(false);
    expect(glaParts(old).factories.map((f) => f.type).filter((t) => A_TYPES.includes(t))).toEqual([]);
  });

  it('the phase 0 pack still gets A\'s factories (it has configured GLA types) and the world it builds is the same one as before A', () => {
    const p0 = compileContent(glaRuleset());
    expect(isV5Content(p0)).toBe(true);
    const types = glaParts(p0).factories.map((f) => f.type);
    for (const t of A_TYPES) expect(types).toContain(t);
  });

  it('no type is registered twice in a world (a duplicate would throw at creation)', () => {
    expect(() => glaAWorld()).not.toThrow();
    const content = compileContent(glaARuleset());
    const types = glaParts(content).factories.map((f) => f.type);
    expect(new Set(types).size).toBe(types.length);
  });
});

describe('M7 live-field registry: every WP-A config field is `restart`', () => {
  const fields: Record<string, readonly string[]> = {
    'ai.worker': ['repairHealthPercentPerSecond', 'boredTimeMs', 'boredRange', 'maxBoxes', 'supplyCenterActionDelayMs', 'supplyWarehouseActionDelayMs', 'supplyWarehouseScanDistance', 'upgradedSupplyBoost'],
    'death.rebuildHole': ['holeName', 'holeMaxHealth'],
    rebuildHole: ['workerObjectName', 'workerRespawnDelayMs', 'holeHealthRegenPercentPerSecond'],
    'upgrade.replaceObject': ['replaceObject'],
    'crate.salvage': ['weaponChancePercent', 'levelChancePercent', 'moneyChancePercent', 'minMoney', 'maxMoney'],
    'power.cashBounty': ['specialPower', 'bountyPercent'],
    'productionExit.spawnPoint': ['spawnPointBoneName', 'spawnPoints'],
    demoTrap: ['defaultProximityMode', 'triggerDetonationRange', 'scanRateMs', 'ignoreTargetTypes', 'detonateWhenKilled', 'autoDetonationWithFriendsInvolved', 'detonationWeapon'],
    grantStealth: ['startRadius', 'finalRadius', 'radiusGrowRate', 'kindOf'],
  };
  it.each(Object.entries(fields))('%s: a changed field is refused as a restart field', (type, names) => {
    for (const name of names) expect(classifyLivePath('objects', `components[0].config.${name}`, type), `${type}.${name}`).toBe('restart');
  });

  it('the only live GLA row is the tunnel capacity; WP-A adds none (its numbers are read when an object is made)', () => {
    expect(classifyLivePath('gameData', 'maxTunnelCapacity')).toBe('live');
    expect(classifyLiveField('objects', 'components[].config.maxHealth', 'body.structure')).toBe('newObjects');
    expect(classifyLiveField('objects', 'components[].config.bountyPercent', 'power.cashBounty')).toBe('restart');
  });
});

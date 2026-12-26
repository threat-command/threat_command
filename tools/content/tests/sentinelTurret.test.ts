// The Null Directive Sentinel aims its turret (graphics, release 2026.10.27-4): its archetype structure.defense.turretGun gives the sim a turret that turns the primary weapon, so
// `turretYaw` follows the target and the model's TURRET part turns. The Rotary Turret, Interceptor and Rail Battery follow (their art is cut into base and head when it loads); the Blockhouse and Flak Nest stay turretless.
import { describe, expect, it } from 'vitest';
import { objectOf, toolchain } from './helpers';

type Any = Record<string, any>;

describe('the Sentinel turret', () => {
  it('has one sim turret that controls the primary weapon', () => {
    const ai = (objectOf(toolchain().built, 'u2050.Sentinel').components as Any[]).find((c) => c.key === 'ai');
    expect(ai.type).toBe('ai.basic');
    expect(ai.config.turrets).toHaveLength(1);
    expect(ai.config.turrets[0]).toMatchObject({ slot: 'main', turnRateDegPerSec: 120, controlledSlots: ['primary'], allowsPitch: false });
  });

  it('the Rotary Turret, Interceptor and Rail Battery have one too: their art has a head that can turn (apps/game/src/render/turretSplit.ts)', () => {
    for (const id of ['u2050.RotaryTurret', 'u2050.Interceptor', 'u2050.RailBattery']) {
      const ai = (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === 'ai');
      expect(ai.config.turrets, id).toHaveLength(1);
      expect(ai.config.turrets[0], id).toMatchObject({ slot: 'main', controlledSlots: ['primary'], allowsPitch: false });
    }
  });

  it('the Blockhouse and Flak Nest keep the turretless archetype: their guns are part of one sandbag ring, so a turning turret would show nothing (needs new art)', () => {
    for (const id of ['u2050.Blockhouse', 'u2050.FlakNest']) {
      const ai = (objectOf(toolchain().built, id).components as Any[]).find((c) => c.key === 'ai');
      expect(ai?.config?.turrets ?? [], id).toEqual([]);
    }
  });
});

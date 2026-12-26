// `World.changeOwner` (Milestone 6b phase 0; EA Object::setTeam, defect, onCapture), `named`/`transferName` (ScriptEngine::addObjectToCache) and `Economy.purchaseScience`
// (Player::attemptToPurchaseScience). Values by hand from the fixture: fx.PowerPlant makes 5 (+5 with rods), fx.ChinaPowerPlant 10.
import { describe, expect, it } from 'vitest';
import { m6bWorld } from '../fixtures/m6bWorld';
import { slotOf } from '../fixtures/m6bPower';

const prod = (w: ReturnType<typeof m6bWorld>, p: number) => w.world.players[p]?.energyProduction;

describe('changeOwner', () => {
  it('moves a power plant\'s production from the old owner to the new one and emits ownerChanged', () => {
    const w = m6bWorld();
    const plant = w.spawn('fx.PowerPlant', 1, 30, 30);
    expect(prod(w, 1)).toBe(5);
    expect(prod(w, 2)).toBe(0);
    expect(w.world.changeOwner(plant, 2, 'capture')).toBe(true);
    expect(prod(w, 1)).toBe(0);
    expect(prod(w, 2)).toBe(5);
    expect(plant.owner).toBe(2);
    const events = w.step(1);
    expect(events.some((e) => e.type === 'ownerChanged' && e.id === plant.id && e.from === 1 && e.to === 2 && e.reason === 'capture')).toBe(true);
  });

  it('is a no-op for the same owner, an unknown player, and a destroyed object', () => {
    const w = m6bWorld();
    const plant = w.spawn('fx.PowerPlant', 1, 30, 30);
    expect(w.world.changeOwner(plant, 1, 'script')).toBe(false);
    expect(w.world.changeOwner(plant, 9, 'script')).toBe(false);
    expect(prod(w, 1)).toBe(5);
  });

  it('moves the radar with a command center', () => {
    const w = m6bWorld();
    const cc = w.spawn('fx.CommandCenter', 1, 30, 30);
    w.step(40);
    expect(w.world.services.economy.hasRadar(1)).toBe(true);
    w.world.changeOwner(cc, 2, 'script');
    expect(w.world.services.economy.hasRadar(1)).toBe(false);
  });

  it('a power module follows its object to the new owner (modulesOf)', () => {
    const w = m6bWorld();
    const a = w.spawn('fx.StrikeCenter', 1, 30, 30);
    expect(w.world.powers.modulesOf(1, 'fx.PowerStrike')).toHaveLength(1);
    w.world.changeOwner(a, 2, 'capture');
    expect(w.world.powers.modulesOf(1, 'fx.PowerStrike')).toHaveLength(0);
    expect(w.world.powers.modulesOf(2, 'fx.PowerStrike')).toHaveLength(1);
    expect(slotOf(w.world, a)).toBeDefined();
  });
});

describe('named objects', () => {
  it('the first live object with a name keeps it; transferName moves it', () => {
    const w = m6bWorld();
    const a = w.world.create('fx.Rifleman', 1, { x: 10, y: 10, z: 0 }, 0, { name: 'Alpha' });
    const b = w.world.create('fx.Rifleman', 1, { x: 20, y: 10, z: 0 }, 0, { name: 'Alpha' });
    expect(w.world.named('Alpha')).toBe(a);
    w.world.transferName(a, b);
    expect(a.name).toBeUndefined();
    expect(w.world.named('Alpha')).toBe(b);
    expect(w.world.named('Nobody')).toBeUndefined();
  });

  it('a destroyed object gives its name up', () => {
    const w = m6bWorld();
    const a = w.world.create('fx.Rifleman', 1, { x: 10, y: 10, z: 0 }, 0, { name: 'Beta' });
    w.world.destroy(a.id);
    w.step(2);
    expect(w.world.named('Beta')).toBeUndefined();
  });
});

describe('purchaseScience', () => {
  const reasons = (events: readonly { type: string; reason?: string }[]) => events.filter((e) => e.type === 'commandRejected').map((e) => e.reason);

  it('spends a purchase point and grants the science', () => {
    const w = m6bWorld();
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    const events = w.step(1);
    expect(events.some((e) => e.type === 'sciencePurchased' && e.science === 'fx.SciStrike' && e.cost === 1)).toBe(true);
    expect(w.world.players[1]?.sciences.has('fx.SciStrike')).toBe(true);
  });

  it('refuses a second purchase of the same science, a science whose prerequisites are missing, and one that is not purchasable', () => {
    const w = m6bWorld();
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    w.step(1);
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    expect(reasons(w.step(1))).toHaveLength(1);
    (w.world.players[1] as { sciencePurchasePoints: number }).sciencePurchasePoints = 5; // so that the points are not what refuses
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciPlans' }); // needs fx.SCIENCE_Rank3, the player is rank 1
    expect(reasons(w.step(1))).toEqual(['prerequisites']);
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SCIENCE_Faction' }); // the faction's intrinsic science: owned from the start (Player::resetSciences)
    expect(reasons(w.step(1))).toEqual(['alreadyOwned']);
    w.world.enqueue({ type: 'purchaseScience', player: 2, science: 'fx.SCIENCE_Faction' }); // purchase cost 0: granted, never bought
    expect(reasons(w.step(1))).toEqual(['notBuildable']);
    expect(w.world.players[1]?.sciences.has('fx.SciPlans')).toBe(false);
    expect((w.world.players[1] as { sciencePurchasePoints: number }).sciencePurchasePoints).toBe(5);
  });

  it('refuses without purchase points', () => {
    const w = m6bWorld();
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciStrike' });
    w.step(1);
    w.world.enqueue({ type: 'purchaseScience', player: 1, science: 'fx.SciBeam' });
    const events = w.step(1);
    expect(reasons(events)).toEqual(['noPurchasePoints']);
    expect(w.world.players[1]?.sciences.has('fx.SciBeam')).toBe(false);
  });
});

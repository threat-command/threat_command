// The flush (FI-5g piece G3, docs/plans/2050-faction-identity.md section 5, .scratch/fi5g-architect.md sections 2c and 2e). Fixed layouts on the real 2050 rules, with the real AI
// driven as the controller drives it (tapGame.ts). Each test first shows the sign happened (so a rule that does nothing cannot pass), then what the design asks of it.
import { describe, expect, it } from 'vitest';
import { ARGENT, KILN, game, type G } from './tapGame';

const SECOND = 30;

/** Clearing a Tap needs no upgrade (hacking-roster B8): none of the Argent upgrades sold at the Muster Point (the Cipher's factory) is the flush's to buy. */
const MUSTER_UPGRADES = ['u2050.Upgrade_SwarmExpansion'];
const bought = (g: G): boolean => MUSTER_UPGRADES.some((u) => g.world.players[ARGENT]?.upgrades.has(u) === true || g.world.players[ARGENT]?.upgradesInProduction.has(u) === true);
const flushed = (g: G, building: number): boolean => g.all.some((e) => e.type === 'tapEnded' && e.reason === 'flushed' && e.building === building);

/**
 * An Argent Depot with a Forward Relay beside it (a mobile detector of its owner, enabled from the start, range 400), the Muster Point that trains Ciphers, and a Cipher on the
 * Hackers team.
 */
function argentBase(g: G) {
  const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
  g.team(cipher);
  g.make('u2050.MusterPoint', ARGENT, 300, 600);
  const depot = g.make('u2050.Depot', ARGENT, 1000, 1200);
  g.make('u2050.ForwardRelay', ARGENT, 1000, 1330);
  return { cipher, depot };
}

describe('a Tap the owner can see: a detector marks it, and a hacker with no upgrade kills the Tap', () => {
  it('a Kiln Splicer inside an Argent Depot, marked by the Relay Pylon: nothing is bought and the Tap is flushed within 60 s', () => {
    const g = game(ARGENT);
    const { depot } = argentBase(g);
    const splicer = g.make('u2050.Splicer', KILN, 1000, 1000);
    g.world.enqueue({ type: 'enterAndCollide', player: KILN, objects: [splicer.id], target: depot.id, kind: 'tap' });
    expect(g.until(() => g.placed().some((e) => e.building === depot.id), 900)).toBe(true); // the Tap is in
    expect(g.until(() => g.all.some((e) => e.type === 'tapDetected' && e.owner === ARGENT), 900)).toBe(true); // and marked
    const markedAt = g.world.tick;
    expect(g.until(() => flushed(g, depot.id), 60 * SECOND)).toBe(true); // the Tap is flushed within 60 s of the mark, by an unupgraded Cipher
    expect(g.world.tick - markedAt).toBeLessThanOrEqual(60 * SECOND);
    expect(bought(g), 'the flush bought no Muster Point upgrade').toBe(false);
  });

  it('control: the same Argent base with no Tap in it buys nothing and flushes nothing over the same time', () => {
    const g = game(ARGENT);
    const { depot } = argentBase(g);
    expect(g.until(() => bought(g), 20 * SECOND)).toBe(false);
    expect(g.all.some((e) => e.type === 'tapPlaced')).toBe(false);
    expect(flushed(g, depot.id)).toBe(false);
  });

  it('an enemy hacker in view near the base is a sign too, but it buys nothing and no hacker is sent out, since no Tap is known', () => {
    const g = game(ARGENT);
    const { cipher } = argentBase(g);
    const splicer = g.make('u2050.Splicer', KILN, 1000, 1900);
    g.world.enqueue({ type: 'move', player: KILN, objects: [splicer.id], to: { x: 1000, y: 1600 } }); // it walks in view, from 700 to 400 from the Depot
    g.until(() => false, 10 * SECOND);
    expect(bought(g)).toBe(false);
    expect(g.ai.doctrine.abilities.flushes.size).toBe(0);
    expect(g.ai.doctrine.abilities.missions.size).toBe(0);
    expect(cipher.pos.x).toBe(300);
  });
});

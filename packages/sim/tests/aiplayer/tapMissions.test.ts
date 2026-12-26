// Tap missions (FI-5g piece G2, .scratch/fi5g-architect.md section 2a and 2e). Fixed layouts on the real 2050 rules (tapGame.ts). Each test
// first shows the mission began (so a rule that does nothing cannot pass), then what the design asks of it.
import { describe, expect, it } from 'vitest';
import { hasStatus } from '../../src/core/status';
import { ARGENT, KILN, game, health, dist, type G } from './tapGame';

describe('target and side: the Tap goes in where no gun reaches, and the hacker is not hurt on the way', () => {
  it('Argent: a Blockhouse covers the front structure; the Tap goes into the uncovered one at the rear, and the Cipher takes no damage', () => {
    const g = game(ARGENT);
    const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
    g.team(cipher);
    g.make('u2050.Blockhouse', KILN, 1000, 1200); // gun range 330
    const front = g.make('u2050.Depot', KILN, 1080, 1200); // inside the Blockhouse's reach
    const rear = g.make('u2050.Depot', KILN, 1000, 1800); // 600 behind it: outside every gun
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true); // the mission began
    expect(g.missions().get(cipher.id)?.target).toBe(rear.id);
    expect(g.until(() => g.placed().length > 0, 3000)).toBe(true);
    expect(g.placed()[0]).toMatchObject({ by: ARGENT, building: rear.id });
    expect(g.placed().some((e) => e.building === front.id)).toBe(false);
    expect(health(cipher)).toBe(1);
  });
});

describe('no target: every approach is covered', () => {
  /** A Depot with a Blockhouse beside it: every point around the Depot and around the Blockhouse is inside the Blockhouse's reach. */
  const covered = (g: G): void => { g.make('u2050.Blockhouse', KILN, 1000, 1250); g.make('u2050.Depot', KILN, 1000, 1200); };

  it('no enter order is given, the Cipher stays home alive, and the AI draws no more random numbers than the same game without the hacker', () => {
    const withHacker = game(ARGENT);
    const cipher = withHacker.make('u2050.Cipher', ARGENT, 300, 1200);
    withHacker.team(cipher);
    covered(withHacker);
    withHacker.tick(1500);
    expect(withHacker.missions().size).toBe(0);
    expect(withHacker.issued.some((c) => c.type === 'enterAndCollide')).toBe(false);
    expect(withHacker.issued.some((c) => c.type === 'move' && c.objects.includes(cipher.id))).toBe(false);
    expect(health(cipher)).toBe(1);
    expect(Math.hypot(cipher.pos.x - 300, cipher.pos.y - 1200)).toBeLessThan(1);

    // the control: the same game with the team's hacker removed; the stream is drawn the same number of times
    const without = game(ARGENT);
    covered(without);
    without.tick(1500);
    expect(withHacker.draws()).toBe(without.draws());
  });

  it('control: the same hacker takes the Depot when no Blockhouse stands beside it (the layout, not the rule, held it back)', () => {
    const g = game(ARGENT);
    const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
    g.team(cipher);
    g.make('u2050.Depot', KILN, 1000, 1200);
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true);
  });
});

describe('the reservation: a hacker on a mission takes no order of its team', () => {
  it('an order for the hacker and another unit is cut down to the other unit, and the mission goes on to its Tap', () => {
    const g = game(ARGENT);
    const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
    const lancer = g.make('u2050.Lancer', ARGENT, 300, 1300);
    g.team(cipher, lancer);
    g.make('u2050.Depot', KILN, 1700, 1200);
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true);
    const before = g.issued.length;
    g.ai.issue({ type: 'attackMove', player: ARGENT, objects: [cipher.id, lancer.id], to: { x: 100, y: 100 } });
    g.ai.issue({ type: 'move', player: ARGENT, objects: [cipher.id], to: { x: 100, y: 100 } });
    const given = g.issued.slice(before);
    expect(given.length).toBe(1);
    expect(given[0]).toMatchObject({ type: 'attackMove', objects: [lancer.id] });
    expect(g.missions().has(cipher.id)).toBe(true);
    expect(g.until(() => g.placed().length > 0, 4000)).toBe(true);
  });
});

describe('freeze: an armed patrol on the route', () => {
  it('the hacker stands still, cloaked, while the patrol is near, then goes on and taps', () => {
    const g = game(ARGENT);
    const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
    g.team(cipher);
    const depot = g.make('u2050.Depot', KILN, 2000, 1200);
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true);
    g.tick(100); // the hacker is under way; the patrol turns up ahead of it, on its route
    const patrol = g.make('u2050.Lancer', KILN, cipher.pos.x + 450, cipher.pos.y);
    const frozenAt: { x: number; y: number }[] = [];
    let cloaked = 0;
    let sent = false;
    for (let i = 0; i < 3000 && g.placed().length === 0; i++) {
      g.tick(1);
      if (g.missions().get(cipher.id)?.state === 'freeze') {
        frozenAt.push({ x: cipher.pos.x, y: cipher.pos.y });
        if (hasStatus(cipher.status, 'stealthed')) cloaked++;
      }
      if (!sent && frozenAt.length >= 90) { // the patrol walks away after three seconds of it
        sent = true;
        g.world.enqueue({ type: 'move', player: KILN, objects: [patrol.id], to: { x: patrol.pos.x, y: 60 } });
      }
    }
    expect(frozenAt.length).toBeGreaterThanOrEqual(90); // it froze (not vacuous)
    const still = frozenAt.slice(15); // the first half second is the stop itself
    const first = still[0] as { x: number; y: number };
    expect(still.every((p) => Math.hypot(p.x - first.x, p.y - first.y) < 1)).toBe(true); // and did not move while frozen
    expect(cloaked).toBeGreaterThan(0); // and was cloaked then
    expect(g.placed().some((e) => e.building === depot.id)).toBe(true); // and tapped afterwards
    expect(health(cipher)).toBe(1);
  });
});

describe('detector: a mobile detector on the straight line', () => {
  it('a Kiln Splicer goes round an Argent Forward Relay, never inside its scan before the last dash, is never detected on the way, and taps', () => {
    const g = game(KILN);
    const splicer = g.make('u2050.Splicer', KILN, 300, 1200);
    g.team(splicer);
    const relay = g.make('u2050.ForwardRelay', ARGENT, 1000, 1200); // scan range 400, on the straight line
    const depot = g.make('u2050.Depot', ARGENT, 1900, 1200);
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true);
    let nearest = Number.POSITIVE_INFINITY;
    let seen = false;
    for (let i = 0; i < 4000 && g.placed().length === 0; i++) {
      g.tick(1);
      const m = g.missions().get(splicer.id);
      if (m !== undefined && m.state !== 'enter') nearest = Math.min(nearest, dist(splicer, relay));
      if (m !== undefined && hasStatus(splicer.status, 'detected')) seen = true;
    }
    expect(nearest).toBeGreaterThan(400);
    expect(seen).toBe(false);
    expect(g.placed().some((e) => e.building === depot.id)).toBe(true);
  });
});

describe('home: the mission fails', () => {
  it('a gun raised beside the target mid-walk leaves no approach: the hacker turns back, reaches home alive and is released to its team', () => {
    const g = game(ARGENT);
    const cipher = g.make('u2050.Cipher', ARGENT, 300, 1200);
    g.team(cipher);
    g.make('u2050.Depot', KILN, 1700, 1200);
    expect(g.until(() => g.missions().size > 0, 400)).toBe(true);
    g.tick(150);
    g.make('u2050.Blockhouse', KILN, 1700, 1250); // every approach to the Depot (and to the Blockhouse) is now inside its reach
    expect(g.until(() => g.missions().get(cipher.id)?.state === 'home', 1500)).toBe(true);
    expect(g.until(() => !g.missions().has(cipher.id), 2000)).toBe(true); // arrived: the reservation is gone
    expect(Math.hypot(cipher.pos.x - 300, cipher.pos.y - 1200)).toBeLessThan(80);
    expect(g.placed().length).toBe(0);
    expect(health(cipher)).toBe(1);
  });
});

// commandButtonHunt (docs/components/command-button-hunt.md): "hunt with this command button". The Hacker's disable button: it looks every 30 ticks across the whole map for the closest enemy
// building its power can be used on, gives itself the power command at it, and the ability runs. Any order from outside ends the hunt.
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import { commandButtonHuntOf } from '../../src/ai/commandButtonHunt';
import { cWorld } from '../fixtures/m6bCWorld';
import { m6bCRuleset } from '../fixtures/m6bCEngine';

/** The fixture's capturer with the hunt module, and its building as one that is immune to capture (kept out of the shared fixture: the m6bC scenarios' hashes cover its templates). */
function captureWorld() {
  const rs = m6bCRuleset();
  const objects = rs.objects as { id: string; kinds: string[]; components: unknown[] }[];
  const cap = objects.find((o) => o.id === 'fxc.Capturer')!;
  const bld = objects.find((o) => o.id === 'fxc.Building')!;
  return cWorld({ ruleset: { ...rs, objects: [...objects, { ...cap, id: 'fxc.HuntCapturer', components: [...cap.components, { key: 'hunt', type: 'commandButtonHunt', config: {} }] }, { ...bld, id: 'fxc.ImmuneBuilding', kinds: [...bld.kinds, 'immuneToCapture'] }] } as typeof rs });
}

const hacked = (o: { disabled: Uint32Array }): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit('hacked'))) !== 0;

describe('commandButtonHunt', () => {
  it('goes for the closest enemy building on the map and hacks it, leaving the farther one alone', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 2, 400, 400);
    const near = w.spawn('fxc.Building', 1, 540, 400);
    const far = w.spawn('fxc.Building', 1, 400, 900);
    expect(commandButtonHuntOf(hk)!.setCommandButton('fxc.CmdHackerDisable')).toBe(true);
    w.step(30 + 220 + 100); // one scan, the unpack and the preparation
    expect(hacked(near)).toBe(true);
    expect(hacked(far)).toBe(false);
  });

  it('skips a target the power cannot be used on (an ally\'s building) and hunts nothing when there is none', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 1, 400, 400);
    const friend = w.spawn('fxc.Building', 3, 520, 400);
    commandButtonHuntOf(hk)!.setCommandButton('fxc.CmdHackerDisable');
    w.step(500);
    expect(hacked(friend)).toBe(false);
  });

  it('refuses a button the unit does not have', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 2, 400, 400);
    expect(commandButtonHuntOf(hk)!.setCommandButton('fxc.CmdCapture')).toBe(false);
    expect(commandButtonHuntOf(hk)!.current()).toBe('');
  });

  it('another order ends the hunt', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 2, 400, 400);
    const bld = w.spawn('fxc.Building', 1, 620, 400);
    commandButtonHuntOf(hk)!.setCommandButton('fxc.CmdHackerDisable');
    expect(commandButtonHuntOf(hk)!.current()).toBe('fxc.CmdHackerDisable');
    w.step(5);
    w.world.enqueue({ type: 'move', player: 2, objects: [hk.id], to: { x: 300, y: 400 } });
    w.step(80);
    expect(commandButtonHuntOf(hk)!.current()).toBe('');
    expect(hacked(bld)).toBe(false);
  });

  // EA CommandButtonHuntUpdate::scanClosestTarget asks canDoSpecialPowerAtObject, which for a capture button is ActionManager::canCaptureBuilding: only a structure that is not immune.
  it('a capture hunt skips the nearer tank and the nearer immune building and takes the farther ordinary building', () => {
    const w = captureWorld();
    const cap = w.spawn('fxc.HuntCapturer', 1, 400, 400);
    const tank = w.spawn('fxc.Tank', 2, 440, 400);
    const immune = w.spawn('fxc.ImmuneBuilding', 2, 400, 480);
    const bld = w.spawn('fxc.Building', 2, 400, 700);
    expect(commandButtonHuntOf(cap)!.setCommandButton('fxc.CmdCapture')).toBe(true);
    w.step(1500);
    expect(bld.owner).toBe(1);
    expect(tank.owner).toBe(2);
    expect(immune.owner).toBe(2);
  });

  it('a capture hunt with only a tank in reach captures nothing', () => {
    const w = captureWorld();
    const cap = w.spawn('fxc.HuntCapturer', 1, 400, 400);
    const tank = w.spawn('fxc.Tank', 2, 440, 400);
    commandButtonHuntOf(cap)!.setCommandButton('fxc.CmdCapture');
    w.step(1500);
    expect(tank.owner).toBe(2);
    expect(cap.pos.x).toBe(400);
  });
});

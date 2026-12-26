import { describe, expect, it } from 'vitest';
import { cuesFor, type CueContext } from '@threat-command/client/audio/cues';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { eventVisibleTo } from '@threat-command/sim';
import { interceptionCues } from '@threat-command/client/audio/munitions';
import { u2050World, type U2050World } from '../../../packages/sim/tests/fixtures/u2050';
import audio from '../../../content/packs/u2050-audio/audio/events.json';
import type { AudioEventsV0 } from '@threat-command/packs';

const catalog = catalogFromAudio(audio as AudioEventsV0, 'Argent');
const context = ({ world }: U2050World): CueContext => ({
  viewer: 1, ownerOf: (id) => world.get(id)?.owner, kindsOf: () => undefined,
  templateOf: (id) => world.get(id)?.template.id, posOf: (id) => world.get(id)?.pos, relation: () => 'enemies',
});

describe('2050 live munition audio', () => {
  it('plays the point-defence recording when a real Forward Relay fires at a guided missile', () => {
    const w = u2050World(1);
    const relay = w.make('u2050.ForwardRelay', 1, 800, 800);
    const missile = w.make('u2050.Shot_GuidedMissile', 2, 840, 800, 20);
    missile.layer = 'air';
    const events = w.run(30).filter((e) => eventVisibleTo(w.world, 1, e));
    const shots = events.filter((e) => e.type === 'weaponFired' && e.source === relay.id && e.target.kind === 'object' && e.target.id === missile.id);
    expect(shots.length).toBeGreaterThan(0);
    const cue = cuesFor(shots, context(w))[0];
    expect(cue).toMatchObject({ name: 'fire', variant: 'u2050.Weapon_ForwardRelayBeam', at: { x: 800, y: 800 } });
    expect(catalog.find('fire', cue?.variant, cue?.by)?.files).toEqual([
      'audio/sfx/Weapon_VigilPointDefense_1.ogg', 'audio/sfx/Weapon_VigilPointDefense_2.ogg', 'audio/sfx/Weapon_VigilPointDefense_3.ogg',
    ]);
    const visible = (id: number) => id === missile.id ? { x: 840, y: 800 } : undefined;
    expect(interceptionCues(events, visible)).toEqual([{ name: 'munition.shotDown', at: { x: 840, y: 800 }, priority: 3 }]);
    expect(interceptionCues(shots, visible)).toEqual([]);
    expect(interceptionCues(events, () => undefined)).toEqual([]);
    expect(catalog.find('munition.shotDown', undefined)?.id).toBe('MunitionShotDown');
  });

  it('plays the missile impact when a real ShadeDive warhead detonates', () => {
    const w = u2050World(11);
    w.make('u2050.ShadeMunition', 1, 300, 300, 20);
    w.make('u2050.Ram', 2, 400, 300);
    const events = w.run(100).filter((e) => e.type === 'weaponDetonated' && e.weapon === 'u2050.Weapon_ShadeDive' && eventVisibleTo(w.world, 1, e));
    expect(events).toHaveLength(1);
    const cues = cuesFor(events, context(w));
    expect(cues).toEqual([{ name: 'detonation', variant: 'missile', at: { x: expect.closeTo(389.004, 3), y: 300 }, priority: 2 }]);
    expect(catalog.find('detonation', cues[0]?.variant)?.id).toBe('DetonationMissile');
  });
});

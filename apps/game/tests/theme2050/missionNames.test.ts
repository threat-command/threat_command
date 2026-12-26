// 4.4's words call the two failover buildings relays, and the panel said "Ops Center". The mission names slot 3's copy only: Argent's AI builds an Ops Center of its own.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/app';
import type { MissionDoc } from '../../../../packages/packs/src/mission';

const doc = JSON.parse(readFileSync(new URL('../../../../content/campaign/act4/blackout.json', import.meta.url), 'utf8')) as MissionDoc;

describe('the relays of mission 4.4', () => {
  const objects = new Map([[7, { template: 'u2050.OpsCenter', owner: 3 }], [8, { template: 'u2050.OpsCenter', owner: 2 }]]);
  const app = Object.assign(Object.create(App.prototype) as object, {
    missionNames: doc.names, names: new Map([['u2050.OpsCenter', 'Ops Center']]), client: { store: { cur: objects } }, nameOfPlayer: () => 'Argent (AI)',
  }) as unknown as { tapNames(): { building(id: number): string } };

  it('reads Relay on the script player\'s buildings and Ops Center on the AI\'s', () => {
    expect(app.tapNames().building(7)).toBe("Argent's Relay");
    expect(app.tapNames().building(8)).toBe("Argent's Ops Center");
  });

  it('covers every building of the failover team', () => {
    const relays = (doc.objects ?? []).filter((o) => o.team === 'failover');
    expect(relays.length).toBe(2);
    for (const o of relays) expect(doc.names?.[`${o.template}@${o.owner}`]).toBe('Relay');
  });
});

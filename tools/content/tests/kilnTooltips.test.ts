// Two Kiln tooltips state numbers (the Breaker's Thermite Charge line and Aircraft Plating): each is read against the committed ruleset the sim runs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PACK = fileURLToPath(new URL('../../../content/packs/u2050-rules/', import.meta.url));
const json = <T>(path: string): T => JSON.parse(readFileSync(PACK + path, 'utf8')) as T;
interface Obj { id: string; components: { key: string; type: string; config: Record<string, unknown> }[] }

const objects = json<{ entries: Obj[] }>('rules/objects.json').entries;
const strings = json<{ strings: { key: string; value: string }[] }>('ui/strings/en.json').strings;
const component = (id: string, type: string, key?: string): Record<string, unknown> => {
  const c = objects.find((o) => o.id === id)?.components.find((x) => x.type === type && (key === undefined || x.key === key));
  if (c === undefined) throw new Error(`no ${type} on ${id}`);
  return c.config;
};
const text = (key: string): string => strings.find((s) => s.key === key)?.value ?? '';

describe('Kiln tooltip numbers', () => {
  it('Aircraft Plating names what each plated aircraft gains', () => {
    const gain = (id: string): unknown => component(id, 'upgrade.maxHealth', 'up.AircraftPlating.0')['addMaxHealth'];
    expect([gain('u2050.Flint'), gain('u2050.Bison'), gain('u2050.Cinder')]).toEqual([70, 134, 60]);
    expect(text('u2050.cmd_upgradeaircraftplating.tip')).toBe('Flints gain 70 health, Bisons 134 and Cinders 60');
  });

  it('the Thermite Charge line names what an Anvil keeps', () => {
    const weapons = json<{ weapons?: unknown } & Record<string, unknown>>('rules/weapons.json');
    const list = Object.values(weapons).find(Array.isArray) as { id: string; damage: { primary: number; type: string } }[];
    expect(list.find((w) => w.id === 'u2050.Weapon_BreakerThermiteBlast')?.damage).toMatchObject({ primary: 600, type: 'unresistable' });
    expect(component('u2050.Anvil', 'body.active')['maxHealth']).toBe(1010);
    expect(text('u2050.breaker.ability.3')).toContain('deals 600 damage that no armour reduces (an Anvil keeps 410 of its 1010)');
  });
});

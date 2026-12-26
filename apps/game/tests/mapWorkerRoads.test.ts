// The map client hands the 2050 world pack's road types to the map worker, so a generated map's compiled roads.json names an atlas the skin pack has (MK-5). The worker is stood in for by a
// recorder: what is checked is the request the page sends, which is where the road types go missing if the wiring is lost.
import { afterEach, describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import type { MapRequest } from '../src/maps/protocol';
import { WORLD_ROAD_TYPES, generateMapInWorker } from '../src/maps/client';

const sent: MapRequest[] = [];
class RecordingWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage(m: MapRequest): void { sent.push(m); queueMicrotask(() => this.onmessage?.({ data: { id: m.id, ok: false, message: 'recorded' } })); }
  terminate(): void { /* nothing */ }
}
const real = (globalThis as { Worker?: unknown }).Worker;
afterEach(() => { (globalThis as { Worker?: unknown }).Worker = real; sent.length = 0; });

describe('the map client', () => {
  it('knows the world pack\'s road types (the gravel track and the paved road)', () => {
    expect(WORLD_ROAD_TYPES?.roads.map((r) => r.id)).toEqual(['u2050.road.Asphalt', 'u2050.road.Gravel']);
    expect(WORLD_ROAD_TYPES?.roads.every((r) => r.texture !== null)).toBe(true);
  });

  it('sends them with a generate request, and the 2050 biome with it', async () => {
    (globalThis as { Worker?: unknown }).Worker = RecordingWorker;
    const settings = { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 3, biome: 'u2050.temperate' } as MapGenSettingsV0;
    await expect(generateMapInWorker(settings, 'fixture')).rejects.toThrow('recorded');
    expect(sent).toHaveLength(1);
    const req = sent[0] as Extract<MapRequest, { kind: 'generate' }>;
    expect(req.kind).toBe('generate');
    expect(req.biome.id).toBe('u2050.temperate');
    expect(req.roadTypes?.roads.some((r) => r.id === req.biome.road)).toBe(true);
  });
});

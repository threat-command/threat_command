// A ContentSource whose files arrive through the content downloader (DS-3): the 2050 game reads its ruleset, maps, art and sounds from a release's content index, and each file is
// fetched the first time something asks for it and kept in the content store. It is a `PackContentSource` (ruleset and maps read as packs are) whose `read` is the downloader, plus
// the things only the art needs: a unit's group is fetched whole when the unit is first asked for, and `prefetchUnit` is the build-button call that starts it earlier.
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import { loadVisualStates } from '@threat-command/client/data/unitSource';
import type { PackLayout } from '@threat-command/client/content/contentSet';
import { PRIORITY } from '@threat-command/client/content/download';
import type { ContentDownloader, Priority } from '@threat-command/client/content/download';
import { validateBindings } from '@threat-command/packs';
import type { AudioEventsV0, SkinBindingsV0, VisualStatesV1 } from '@threat-command/packs';
import { PackContentSource } from './contentSource';

const dec = new TextDecoder();
const AUDIO_PACK = 'u2050-audio';

export class DownloadedContentSource extends PackContentSource {
  private readonly bindings = new Map<string, Promise<SkinBindingsV0>>();

  constructor(label: string, layout: PackLayout, readonly downloader: ContentDownloader) {
    super(label, layout, async (path) => {
      const slash = path.indexOf('/');
      if (slash <= 0) throw new Error(`${path}: a content path starts with its pack`);
      return downloader.readFile(path.slice(0, slash), path.slice(slash + 1), PRIORITY.needed);
    });
  }

  private bindingsOf(pack: string): Promise<SkinBindingsV0> {
    let p = this.bindings.get(pack);
    if (p === undefined) {
      p = (async () => {
        await this.downloader.ensureGroup('core', PRIORITY.needed, 'game files');
        const doc: unknown = JSON.parse(dec.decode(await this.downloader.readFile(pack, 'bindings.json', PRIORITY.needed)));
        const r = validateBindings(doc);
        if (!r.ok) throw new Error(`${this.label}: ${pack}/bindings.json is invalid`);
        return doc as SkinBindingsV0;
      })();
      this.bindings.set(pack, p);
      p.catch(() => this.bindings.delete(pack));
    }
    return p;
  }

  /** The unit's art, whole, before the promise resolves: its models, animations and textures are all in the store. Rejects for a unit the release has no art for (the caller keeps its stand-in). */
  override async loadUnit(id: string, priority: Priority = PRIORITY.needed): Promise<LoadedUnit> {
    const u = this.downloader.view.unit(id);
    if (u === undefined) throw new Error(`${this.label} has no art for ${id}`);
    const pack = this.downloader.packSource(u.pack);
    const bindings = await this.bindingsOf(u.pack);
    await this.downloader.ensureGroup(u.group, priority, id);
    return { id, visualStates: withSunShadow(await loadVisualStates(pack, bindings, id)), pack, diagnostics: [] };
  }

  /** The build-button call: start fetching a unit's art now (interactive priority, ahead of anything queued behind it) so its build time hides the download. */
  prefetchUnit(id: string): Promise<void> {
    return this.downloader.ensureUnit(id, PRIORITY.interactive);
  }

  /** How soon the running match wants each unit's art (`ContentDownloader.demand`). */
  demandUnits(units: ReadonlyMap<string, Priority>): void {
    const groups = new Map<string, Priority>();
    for (const [id, priority] of units) {
      const u = this.downloader.view.unit(id);
      if (u !== undefined && priority < (groups.get(u.group) ?? Infinity)) groups.set(u.group, priority);
    }
    this.downloader.demand(groups);
  }

  /** The download group of a unit's art and its size in bytes (null for a unit the release has no art for). */
  groupInfo(id: string): { group: string; bytes: number } | null {
    const u = this.downloader.view.unit(id);
    if (u === undefined) return null;
    return { group: u.group, bytes: this.downloader.index.groups[u.group]?.bytes ?? 0 };
  }

  /**
   * The load screen's fetch: every group these units need, at the "needed" priority (ahead of the background stream), and `onProgress` with the share of the bytes whose group has
   * arrived. A group that fails is skipped (the unit keeps its stand-in) and counts as done, so the screen never waits on it. While files that were not stored are on their way,
   * `waiting` says how many of their bytes are in, file by file (the screen's "MB of MB" line), and how many of the files.
   */
  async preloadUnits(ids: readonly string[], onProgress: (fraction: number, waiting?: { done: number; total: number; files: { done: number; total: number } }) => void): Promise<void> {
    const groups = new Map<string, number>();
    for (const id of ids) { const g = this.groupInfo(id); if (g !== null) groups.set(g.group, g.bytes); }
    const total = [...groups.values()].reduce((a, b) => a + b, 0);
    let done = 0;
    onProgress(0);
    const files = new Map([...groups.keys()].map((g) => [g, this.downloader.view.hashesOf([g])]));
    const missing = new Map<string, number>();
    for (const [hash, size] of this.downloader.view.hashesOf([...groups.keys()])) if (!(await this.downloader.has(hash))) missing.set(hash, size);
    const need = [...missing.values()].reduce((a, b) => a + b, 0);
    const count = missing.size;
    let got = 0;
    let fraction = 0;
    const report = (): void => onProgress(fraction, got < need ? { done: got, total: need, files: { done: count - missing.size, total: count } } : undefined);
    const arrived = (hash: string): void => { const size = missing.get(hash); if (size !== undefined) { missing.delete(hash); got += size; report(); } };
    if (need > 0) report();
    await Promise.all([...groups].map(async ([group, bytes]) => {
      const wanted = [...(files.get(group) ?? [])];
      try {
        await Promise.all(wanted.map(([hash, size]) => this.downloader.ensureStored(hash, size, PRIORITY.needed).then(() => arrived(hash))));
      } catch { for (const [hash] of wanted) arrived(hash); /* the unit keeps its stand-in */ }
      done += bytes;
      fraction = total === 0 ? 1 : Math.min(1, done / total);
      report();
    }));
    onProgress(1);
  }

  /** The rest of a roster, streamed while the player plays (background priority: never more than two requests, so a build button always has a free slot). */
  async streamUnits(ids: readonly string[], priority: Priority = PRIORITY.background): Promise<void> {
    for (const id of ids) {
      const u = this.downloader.view.unit(id);
      if (u !== undefined) await this.downloader.ensureGroup(u.group, priority, id);
    }
  }

  override async audioCatalog(): Promise<AudioEventsV0 | null> {
    if (this.downloader.view.file(AUDIO_PACK, 'audio/events.json') === undefined) return null;
    return JSON.parse(dec.decode(await this.downloader.readFile(AUDIO_PACK, 'audio/events.json', PRIORITY.needed))) as AudioEventsV0;
  }

  override async audioSample(path: string): Promise<Uint8Array | null> {
    if (this.downloader.view.file(AUDIO_PACK, path) === undefined) return null;
    return this.downloader.readFile(AUDIO_PACK, path, PRIORITY.needed);
  }
}

/**
 * The shipped 2050 art casts the sun's shadow, as Zero Hour's vehicles and structures do (`SHADOW_VOLUME`). The release's visual states are `gen.visual-states/0`, which has no shadow field,
 * and the upgrade to v1 fills "none", so without this nothing 2050 cast a shadow and every model looked pasted onto the ground. A document that names its own shadow keeps it.
 */
export function withSunShadow(vs: VisualStatesV1): VisualStatesV1 {
  if (vs.shadow.type !== 'none') return vs;
  return { ...vs, shadow: { ...vs.shadow, type: 'volume' } };
}

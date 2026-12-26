// The page side of the editor's map worker: one worker kept for the session, a promise per request. See mapWorker.ts and protocol.ts.
import type { MapSrcFolder } from '@threat-command/mapkit';
import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import type { Analyse, CompileResponse, EditorRequest, EditorResponse, FolderPayload, GenerateResponse } from './protocol';

type Body = EditorRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

export const payloadOf = (f: MapSrcFolder): FolderPayload => ({ doc: f.doc, height: f.height, paint: f.paint, passability: f.passability });
export const folderOfPayload = (p: FolderPayload): MapSrcFolder => ({ doc: p.doc, height: p.height, paint: p.paint, passability: p.passability });

export class EditorWorker {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve(v: CompileResponse | GenerateResponse): void; reject(e: Error): void }>();

  private ensure(): Worker {
    if (this.worker !== null) return this.worker;
    const w = new Worker(new URL('./mapWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<EditorResponse>) => {
      const p = this.waiting.get(e.data.id);
      if (p === undefined) return;
      this.waiting.delete(e.data.id);
      if (e.data.ok) p.resolve(e.data.value); else p.reject(new Error(e.data.message));
    };
    w.onerror = (e) => {
      const err = new Error(e.message || 'the map worker failed');
      for (const p of this.waiting.values()) p.reject(err);
      this.waiting.clear();
      w.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  private request<T extends CompileResponse | GenerateResponse>(body: Body): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (v: CompileResponse | GenerateResponse) => void, reject });
      this.ensure().postMessage({ ...body, id } as EditorRequest);
    });
  }

  /** Compiles a source (and checks it as asked). The source is copied to the worker; the page keeps its own. */
  compile(folder: MapSrcFolder, palette: MapPaletteV0, analyse: Analyse, pack: boolean): Promise<CompileResponse> {
    return this.request<CompileResponse>({ kind: 'compile', folder: payloadOf(folder), palette, analyse, pack });
  }

  async generate(settings: MapGenSettingsV0, palette: MapPaletteV0, biome: MapBiomeV0, extra: { mapId?: string; title?: string; author?: string } = {}): Promise<MapSrcFolder> {
    const r = await this.request<GenerateResponse>({ kind: 'generate', settings, palette, biome, ...extra });
    return folderOfPayload(r.folder);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const p of this.waiting.values()) p.reject(new Error('the map worker was closed'));
    this.waiting.clear();
  }
}

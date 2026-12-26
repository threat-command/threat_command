// `install.json` (gen.install/0): what a stored install is, written when the conversion finishes and read by the front door, Manage and the play path.
// Docs: docs/plans/two-paths.md 5.1 "What is stored". The converted pack tree lives beside it under the same folder.
export const INSTALL_FILE = 'install.json';
export const PROGRESS_FILE = '_progress.json';
/** Layout of a stored install. 1 is the current one; 0 is the first (no `layout`, `bytes` or `files` fields). `migrate.ts` upgrades older ones on open. */
export const STORE_LAYOUT = 1;

export interface InstallManifestV0 {
  schema: 'gen.install/0';
  layout: number;
  game: string;
  installId: string;
  /** `IMPORTER_VERSION` of the importer that converted it: bumped when the importer's OUTPUT changes, not its code */
  importerVersion: string;
  profile: 'stock' | 'modded';
  edition: string | null;
  language: string;
  packSchemas: Record<string, string>;
  /** The archives that were read: name, directory ('zh' or 'base') and size at the time. */
  archives: { name: string; dir: 'zh' | 'base'; size: number }[];
  /** Detector warnings the player saw (kept so Manage can show them again). */
  warnings: string[];
  ignoredMods: string[];
  /** false while a conversion is unfinished */
  complete: boolean;
  bytes: number;
  files: number;
  createdAt: string;
}

const dec = new TextDecoder();
const enc = new TextEncoder();

export function serializeManifest(m: InstallManifestV0): Uint8Array { return enc.encode(`${JSON.stringify(m, null, 2)}\n`); }

export function parseInstallManifest(bytes: Uint8Array): InstallManifestV0 {
  let v: unknown;
  try { v = JSON.parse(dec.decode(bytes)); } catch (e) { throw new Error(`install.json is not valid JSON: ${e instanceof Error ? e.message : String(e)}`); }
  const o = v as Record<string, unknown>;
  if (typeof v !== 'object' || v === null || o.schema !== 'gen.install/0') throw new Error('install.json is not a gen.install/0 document');
  for (const k of ['game', 'installId', 'importerVersion'] as const) if (typeof o[k] !== 'string') throw new Error(`install.json: "${k}" must be a string`);
  const num = (k: string, d: number): number => (typeof o[k] === 'number' ? (o[k] as number) : d);
  return {
    schema: 'gen.install/0',
    layout: num('layout', 0),
    game: o.game as string,
    installId: o.installId as string,
    importerVersion: o.importerVersion as string,
    profile: o.profile === 'modded' ? 'modded' : 'stock',
    edition: typeof o.edition === 'string' ? o.edition : null,
    language: typeof o.language === 'string' ? o.language : 'English',
    packSchemas: (o.packSchemas ?? {}) as Record<string, string>,
    archives: Array.isArray(o.archives) ? (o.archives as InstallManifestV0['archives']) : [],
    warnings: Array.isArray(o.warnings) ? (o.warnings as string[]) : [],
    ignoredMods: Array.isArray(o.ignoredMods) ? (o.ignoredMods as string[]) : [],
    complete: o.complete === true,
    bytes: num('bytes', 0),
    files: num('files', 0),
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : '',
  };
}

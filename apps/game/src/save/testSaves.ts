// The test saves (docs/qa/test-saves.md): ten 2050 games started in progress, committed in content/test-saves/ and part of the game build, so the dev game and pilot list the same ones.
// Each row asks for a picture (`thumb: true`); the load screen draws the save's map (ui/theme2050/testSaveThumb.ts). The load screen shows them after the player's own saves (`TEST_PREFIX` ids), in a private build only (`listedTestSaves`); a load reads the file and hands the save to the save service like any other. Read-only: nothing here writes.
import { SERVER_INSTALL_ENABLED } from '@threat-command/client/data/serverInstall';
import { parseSave } from '@threat-command/client/save/format';
import type { SaveMetaV1, SaveV1 } from '@threat-command/client/save/format';
import type { SaveEntry } from '@threat-command/client/save/library';

export const TEST_PREFIX = 'test:';
export const isTestSave = (id: string): boolean => id.startsWith(TEST_PREFIX);

/** The files and manifest of content/test-saves/ as the bundler serves them (URLs); none when the folder is empty. */
const FILES = import.meta.glob('../../../../content/test-saves/*.tcsave', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const INDEX = import.meta.glob('../../../../content/test-saves/index.json', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

interface IndexDoc { schema: string; saves: { id: string; file: string; meta: SaveMetaV1; bytes: number }[] }

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
const defaultFetch: Fetcher = (url) => fetch(url);

const urlOf = (file: string): string | null => {
  const key = Object.keys(FILES).find((k) => k.endsWith(`/${file}`));
  return key === undefined ? null : (FILES[key] as string);
};

/** The test saves as list entries (`test:<id>`), in the order the manifest gives. Empty when the build has none or the manifest cannot be read. */
export async function testSaveEntries(fetcher: Fetcher = defaultFetch): Promise<SaveEntry[]> {
  const url = Object.values(INDEX)[0];
  if (url === undefined) return [];
  try {
    const r = await fetcher(url);
    if (!r.ok) return [];
    const doc = JSON.parse(await r.text()) as IndexDoc;
    if (doc.schema !== 'gen.test-saves/0' || !Array.isArray(doc.saves)) return [];
    return doc.saves.filter((s) => urlOf(s.file) !== null).map((s) => ({ ...s.meta, id: `${TEST_PREFIX}${s.id}`, kind: 'manual' as const, bytes: s.bytes, thumb: true }));
  } catch { return []; }
}

/** What the load screen lists: the test saves in a private build (GEN_PRIVATE_BUILD=1, the owner's dev game), none in a public one. */
export async function listedTestSaves(privateBuild: boolean = SERVER_INSTALL_ENABLED, fetcher: Fetcher = defaultFetch): Promise<SaveEntry[]> {
  return privateBuild ? testSaveEntries(fetcher) : [];
}

/** One test save, parsed and checked like any save. Throws with the reason a file cannot be read. */
export async function readTestSave(id: string, fetcher: Fetcher = defaultFetch): Promise<SaveV1> {
  const stem = id.startsWith(TEST_PREFIX) ? id.slice(TEST_PREFIX.length) : id;
  const url = urlOf(`${stem}.tcsave`);
  if (url === null) throw new Error(`there is no test save "${stem}" in this build`);
  const r = await fetcher(url);
  if (!r.ok) throw new Error(`the test save "${stem}" could not be fetched (HTTP ${r.status})`);
  const v = JSON.parse(await r.text()) as Record<string, unknown>;
  delete v['thumbnail'];
  return parseSave(v);
}

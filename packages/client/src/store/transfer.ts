// Copies an install from one store to another (move to a library folder, or from one folder to the browser's storage), sequentially, then makes the target's library point at it.
// The copy is whole or absent: install.json goes last, and the library is only updated after it. Nothing is deleted here; the caller removes the old copy once the new one is current.
import { INSTALL_FILE } from './installManifest';
import { walk } from './contentStore';
import type { ContentStore } from './contentStore';
import { updateLibrary } from './library';

export async function copyInstall(from: ContentStore, to: ContentStore, game: string, installId: string, progress: (done: number, total: number) => void = () => undefined): Promise<void> {
  const root = `${game}/${installId}/`;
  const files = (await walk(from, root.replace(/\/$/, ''))).filter((p) => p !== INSTALL_FILE);
  let n = 0;
  for (const rel of files) {
    const bytes = await from.read(`${root}${rel}`);
    if (bytes === null) throw new Error(`${rel} vanished while copying`);
    await to.write(`${root}${rel}`, bytes);
    if (++n % 100 === 0) progress(n, files.length + 1);
  }
  const manifest = await from.read(`${root}${INSTALL_FILE}`);
  if (manifest === null) throw new Error('the install to copy has no install.json');
  await to.write(`${root}${INSTALL_FILE}`, manifest);
  await updateLibrary(to, (lib) => { lib.games[game] = { current: installId }; });
  progress(files.length + 1, files.length + 1);
}

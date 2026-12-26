// "Save a backup file": the converted install in one file the player keeps (packages/client/src/store/backup.ts). Written only by this explicit save action, to a place the player picks
// (the browser's save dialog, or a download), and never uploaded.
import { exportBackup } from '@threat-command/client/store/backup';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import type { InstallManifestV0 } from '@threat-command/client/store/installManifest';

const NAME = 'Threat Command - Zero Hour backup.tcbackup';

/** Returns the name saved to, or 'cancelled'. */
export async function saveBackupFile(store: ContentStore, root: string, manifest: InstallManifestV0): Promise<string> {
  const blob = await exportBackup(store, root, manifest);
  const w = window as unknown as { showSaveFilePicker?: (o: { suggestedName: string }) => Promise<{ name: string; createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }> };
  if (w.showSaveFilePicker !== undefined) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName: NAME });
      const out = await handle.createWritable();
      await out.write(blob);
      await out.close();
      return handle.name;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }
  // no save dialog (Firefox, Safari): a download, which the browser files wherever the player keeps downloads
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = NAME;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return NAME;
}

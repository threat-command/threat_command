// Where the editor keeps the player's maps (docs/plans/maps-2050.md section 7): the library folder the player chose, when the browser still lets the page write to it, else the browser's
// private storage (OPFS). Firefox and Safari cannot write to a chosen folder, so their maps go to OPFS and the screens say so. Nothing here is sent anywhere.
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import type { ContentStore } from '@threat-command/client/store/contentStore';
import { HandleContentStore, openOpfsStore } from '@threat-command/client/store/handleStore';
import { folderPermission, openIdbKeyValue, recallChoice, recallFolder } from '@threat-command/client/store/handle';

export async function openMapStore(): Promise<ContentStore> {
  try {
    const kv = await openIdbKeyValue();
    if (kv !== null && (await recallChoice(kv)) === 'folder') {
      const handle = await recallFolder(kv);
      if (handle !== null && (await folderPermission(handle, false)) === 'granted') return new HandleContentStore('folder', handle.name, handle);
    }
  } catch { /* fall through to private storage */ }
  const opfs = await openOpfsStore();
  // a window with no storage at all (some private windows): the maps live for this page only, and the screens say so
  return opfs ?? new MemoryContentStore();
}

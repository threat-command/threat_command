// A store the page and its workers can both open: a description that structured-clones (a directory handle is cloneable), turned into a ContentStore on either side.
import { HandleContentStore, openOpfsStore } from './handleStore';
import type { FsDirectoryHandleLike } from './handleStore';
import type { ContentStore } from './contentStore';

export type StoreTarget =
  | { kind: 'opfs'; folder?: string }
  | { kind: 'fsa'; handle: FsDirectoryHandleLike }
  /** QA seam, dev server only (`?qa-library=http`): a folder on the dev machine behind /__gen/qa-library/, standing in for a folder the player picked. Never in a production build. */
  | { kind: 'qa-http'; base: string };

export async function openTarget(t: StoreTarget): Promise<ContentStore> {
  switch (t.kind) {
    case 'opfs': {
      const s = await openOpfsStore(t.folder);
      if (s === null) throw new Error('this browser has no private file storage (OPFS) available here, for example in a private window');
      return s;
    }
    case 'fsa': return new HandleContentStore('folder', t.handle.name, t.handle);
    case 'qa-http': {
      if (!import.meta.env.DEV) throw new Error('the QA library seam exists only on the dev server');
      return (await import('../dev/qaLibraryStore')).qaHttpStore(t.base);
    }
  }
}

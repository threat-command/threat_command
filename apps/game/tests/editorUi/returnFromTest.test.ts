// Back from a test game the editor's placed things (trees, supply, start flags) were not drawn: their instances were in the scene and none reached the screen until their source
// meshes were made again. The drawing itself is proven in the browser; this holds the call.
import { describe, expect, it } from 'vitest';
import { EditorSession } from '../../src/editor/session';

describe('returning from a test game', () => {
  it('draws the editor markers again', () => {
    const calls: string[] = [];
    const nothing = (): void => {};
    const session = {
      testPlayState: { active: true, logicHash: 'h' },
      seam: { setTestPlayPaused: nothing, endTestPlay: () => calls.push('end'), gs: { setTerrain: nothing }, setFrameHook: nothing },
      view: { root: { setEnabled: (on: boolean) => calls.push(`root ${on}`) }, redrawMarkers: () => calls.push('markers') },
      inputEl: { style: { display: 'none' } }, scheduleEmit: nothing,
    };
    EditorSession.prototype.returnFromTestPlay.call(session as unknown as EditorSession);
    expect(calls).toEqual(['end', 'root true', 'markers']);
  });
});

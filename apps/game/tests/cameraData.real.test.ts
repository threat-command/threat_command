// The camera limits of `input/camera.ts` are the stock GameData.ini's (`CameraPitch`, `CameraHeight`, `MinCameraHeight`, `MaxCameraHeight`). Local only: reads solar.io's install (READ ONLY).
import { expect, it } from 'vitest';
import { ZH, defineRealGuard, describeReal } from '../../../packages/importer/tests/realdata/env';
import { findBaseDirectory, openGameData } from '@threat-command/importer';
import { fsDirectory } from '../../../packages/importer/src/node';
import { EA_CAMERA } from '../src/input/camera';

defineRealGuard();
const d = describeReal;

d('real data: the camera limits', () => {
  it('EA_CAMERA equals the install\'s GameData.ini', async () => {
    const zh = fsDirectory(ZH as string);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const text = new TextDecoder('latin1').decode(await data.vfs.read('data/ini/gamedata.ini'));
    const value = (key: string): number => {
      const m = new RegExp(`^\\s*${key}\\s*=\\s*([0-9.]+)`, 'mi').exec(text);
      expect(m, key).not.toBeNull();
      return Number((m as RegExpExecArray)[1]);
    };
    expect({ pitchDeg: value('CameraPitch'), height: value('CameraHeight'), minHeight: value('MinCameraHeight'), maxHeight: value('MaxCameraHeight') }).toEqual(EA_CAMERA);
  }, 60_000);
});

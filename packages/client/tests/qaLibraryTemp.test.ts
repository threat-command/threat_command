// Windows pass D6: GEN_QA_LIBRARY only accepted /tmp, /private/tmp and /private/var/folders, so a Windows %TEMP% folder was refused. The machine's own temp directory is
// accepted now; the other refusals (repo, Zero Hour data, a non-temp folder) are unchanged. `tempRoots` is the seam for a test on any OS.
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultTempRoots, qaLibraryDir } from '../src/dev/qaLibraryPlugin';

let base: string;
let lib: string;
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'gen-qalib-')));
  lib = join(base, 'lib');
  mkdirSync(lib);
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('GEN_QA_LIBRARY temp-directory rule', () => {
  it('accepts a folder under the machine temp directory (the Windows %TEMP% case), whatever the fixed POSIX list says', () => {
    expect(qaLibraryDir({ GEN_QA_LIBRARY: lib }, '/nonexistent-repo', [base])).toBe(lib);
  });
  it('refuses a folder that is under none of the temp roots', () => {
    expect(() => qaLibraryDir({ GEN_QA_LIBRARY: lib }, '/nonexistent-repo', [join(base, 'elsewhere')])).toThrow('not under a temp directory');
  });
  it('the defaults include os.tmpdir()', () => {
    expect(defaultTempRoots()).toContain(tmpdir());
    expect(qaLibraryDir({ GEN_QA_LIBRARY: lib }, '/nonexistent-repo')).toBe(lib);
  });
  it('still refuses a folder inside the repo even when it is under a temp root', () => {
    expect(() => qaLibraryDir({ GEN_QA_LIBRARY: lib }, base, [base])).toThrow('inside the repo');
  });
  it('still refuses a folder that overlaps the Zero Hour data', () => {
    expect(() => qaLibraryDir({ GEN_QA_LIBRARY: lib, GEN_ZH_DATA: base }, '/nonexistent-repo', [base])).toThrow('overlaps');
  });
});

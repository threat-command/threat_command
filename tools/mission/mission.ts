// `npm run mission -- validate <file>`: checks one campaign mission (docs/formats/mission.md) against the 2050 ruleset, its core map and its words. Exit 1 on any fault.
import { resolve } from 'node:path';
import { REPO, checkMissionFile, templateIds } from '../content/lib/missions';

async function main(): Promise<void> {
  const [cmd, file] = process.argv.slice(2);
  if (cmd !== 'validate' || file === undefined) {
    console.error('usage: npm run mission -- validate <content/campaign/act1/landfall.json>');
    process.exit(2);
  }
  const problems = await checkMissionFile(REPO, resolve(file), templateIds(REPO));
  for (const p of problems) console.error(`problem: ${p}`);
  if (problems.length > 0) process.exit(1);
  console.log(`ok: ${file}`);
}

void main();

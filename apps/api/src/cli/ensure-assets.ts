/**
 * Recreates the demo website pictures and prospectus when they are missing.
 *
 * Free hosts (such as Render's free plan) wipe the server's disk on every restart, while the
 * database keeps pointing at /files/public/seed/... Run before the API starts:
 *   node apps/api/dist/cli/ensure-assets.js
 * It only writes the generated demo files; it never touches uploads.
 */
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { generateAssets } from '../seed/assets';

async function main() {
  const base = process.cwd().endsWith(`apps${sep}api`) ? join(process.cwd(), '..', '..') : process.cwd();
  const root = resolve(base, process.env.STORAGE_LOCAL_ROOT || './storage');
  if (existsSync(join(root, 'public', 'seed', 'logo.svg'))) {
    console.log('Demo website files are present.');
    return;
  }
  await generateAssets(root);
  console.log(`Recreated the demo website files in ${join(root, 'public', 'seed')}`);
}

main().catch((e) => {
  console.error('Could not recreate the demo website files:', e);
  process.exit(1);
});

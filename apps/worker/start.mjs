// Starts the EduSphere background worker. It reuses the API build (apps/api/dist) so that
// jobs apply exactly the same business rules as the API. Build the API first: pnpm --filter @edusphere/api build
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, '..', 'api', 'dist', 'worker.js');
if (!existsSync(entry)) {
  console.error(`Worker entry not found at ${entry}. Run "pnpm --filter @edusphere/api build" first.`);
  process.exit(1);
}
process.env.EDUSPHERE_WORKER = '1';
await import(pathToFileURL(entry).href);

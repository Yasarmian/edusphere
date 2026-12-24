#!/usr/bin/env node
// Thin wrapper around the API's backup CLI (apps/api/src/cli/backup.ts). Build the API first.
//   node infrastructure/scripts/backup.mjs create|list|verify <id>|restore <file> --target-url <url> --yes
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entry = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'api', 'dist', 'cli', 'backup.js');
if (!existsSync(entry)) { console.error('Build the API first: pnpm --filter @edusphere/api build'); process.exit(1); }
await import(pathToFileURL(entry).href);

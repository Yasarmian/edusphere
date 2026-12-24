import 'dotenv/config';
import path from 'node:path';
import { defineConfig } from 'prisma/config';
import { PrismaPg } from '@prisma/adapter-pg';

// Migrations / CLI:
//   PRISMA_SCHEMA_ENGINE=classic (default) uses Prisma's native schema engine
//   (downloaded automatically on first use).
//   PRISMA_SCHEMA_ENGINE=js uses the bundled WASM schema engine through the
//   node-postgres adapter (no download). For fully offline environments use
//   `pnpm db:migrate:offline` (infrastructure/scripts/migrate.mjs).
// Runtime: the generated client is Rust-free (engineType "client") and always
// connects through @prisma/adapter-pg - see apps/api/src/prisma/prisma.service.ts.
const useJsEngine = process.env.PRISMA_SCHEMA_ENGINE === 'js';

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    path: path.join('prisma', 'migrations'),
    seed: 'tsx prisma/seed/index.ts',
  },
  ...(useJsEngine
    ? {
        experimental: { adapter: true },
        engine: 'js' as const,
        adapter: async () => new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
      }
    : {}),
});

# EduSphere API and worker image (same image, different command).
# Build from the repository root:  docker build -f infrastructure/docker/api.Dockerfile -t edusphere-api .
FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json prisma.config.ts ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/website/package.json apps/website/
COPY apps/dashboard/package.json apps/dashboard/
COPY packages/types/package.json packages/types/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
COPY packages/config/package.json packages/config/
RUN pnpm install --frozen-lockfile
COPY prisma ./prisma
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/worker ./apps/worker
COPY infrastructure/scripts ./infrastructure/scripts
RUN pnpm exec prisma generate \
 && pnpm --filter @edusphere/types --filter @edusphere/validation build \
 && pnpm --filter @edusphere/api build

FROM node:22-bookworm-slim AS runtime
# postgresql-client provides pg_dump / pg_restore for the backup job
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client ca-certificates tini \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd -r edusphere && useradd -r -g edusphere -d /app edusphere
WORKDIR /app
ENV NODE_ENV=production TZ=Asia/Karachi STORAGE_LOCAL_ROOT=/app/storage BACKUP_DIR=/app/backups
COPY --from=build --chown=edusphere:edusphere /app /app
RUN mkdir -p /app/storage/public /app/storage/private /app/backups && chown -R edusphere:edusphere /app/storage /app/backups
USER edusphere
EXPOSE 4000
ENTRYPOINT ["/usr/bin/tini", "--"]
# Apply pending migrations, then start the API. The worker overrides this command.
CMD ["sh", "-c", "node infrastructure/scripts/migrate.mjs && node apps/api/dist/main.js"]

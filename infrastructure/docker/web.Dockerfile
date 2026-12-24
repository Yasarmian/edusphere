# EduSphere Next.js image for the public website or the dashboard.
#   docker build -f infrastructure/docker/web.Dockerfile --build-arg APP=website   -t edusphere-website .
#   docker build -f infrastructure/docker/web.Dockerfile --build-arg APP=dashboard -t edusphere-dashboard .
FROM node:22-bookworm-slim AS build
ARG APP
ARG INTERNAL_API_URL=http://api:4000/api/v1
ARG NEXT_PUBLIC_WEBSITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_DASHBOARD_URL=http://localhost:3001
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT_STANDALONE=1 \
    INTERNAL_API_URL=$INTERNAL_API_URL NEXT_PUBLIC_WEBSITE_URL=$NEXT_PUBLIC_WEBSITE_URL NEXT_PUBLIC_DASHBOARD_URL=$NEXT_PUBLIC_DASHBOARD_URL
RUN test -n "$APP" || (echo "Pass --build-arg APP=website|dashboard" && exit 1)
RUN corepack enable
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/website/package.json apps/website/
COPY apps/dashboard/package.json apps/dashboard/
COPY packages/types/package.json packages/types/
COPY packages/validation/package.json packages/validation/
COPY packages/ui/package.json packages/ui/
COPY packages/config/package.json packages/config/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY packages ./packages
COPY apps/$APP ./apps/$APP
RUN pnpm --filter @edusphere/types --filter @edusphere/validation build && pnpm --filter "./apps/$APP" build

FROM node:22-bookworm-slim AS runtime
ARG APP
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 TZ=Asia/Karachi HOSTNAME=0.0.0.0 PORT=3000 APP=$APP
RUN groupadd -r edusphere && useradd -r -g edusphere edusphere
WORKDIR /app
COPY --from=build --chown=edusphere:edusphere /app/apps/$APP/.next/standalone ./
COPY --from=build --chown=edusphere:edusphere /app/apps/$APP/.next/static ./apps/$APP/.next/static
COPY --from=build --chown=edusphere:edusphere /app/apps/$APP/public ./apps/$APP/public
USER edusphere
EXPOSE 3000
CMD ["sh", "-c", "node apps/$APP/server.js"]

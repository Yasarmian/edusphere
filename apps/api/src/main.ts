import 'reflect-metadata';
import { INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import express from 'express';
import { join } from 'node:path';
import { env } from './config/env';
import { AppModule } from './app.module';
import { StorageService } from './common/storage.service';
import { diagnoseDbError } from './common/db-diagnosis';
import { PrismaService } from './prisma/prisma.service';

/** Shared app configuration (also used by the integration tests). */
export function configureApp(app: INestApplication) {
  const e = env();
  const ex = app as NestExpressApplication;
  ex.set('trust proxy', 1);
  ex.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], scriptSrc: ["'self'", "'unsafe-inline'"], styleSrc: ["'self'", "'unsafe-inline'"] } },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  const origins = e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, ok?: boolean) => void) => cb(null, !origin || origins.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key'],
  });
  // public uploads (website images, prospectus). Private files are only served through signed URLs.
  const storage = app.get(StorageService);
  app.use('/files/public', express.static(join(storage.localRoot, 'public'), { index: false, dotfiles: 'deny', maxAge: '7d', setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff') }));
  app.setGlobalPrefix('api/v1', { exclude: ['health'] });
  return app;
}

/** Checks the database once at start-up and prints a plain-language fix if it is not usable. */
async function reportDatabaseState(app: NestExpressApplication) {
  const log = new Logger('Database');
  try {
    const prisma = app.get(PrismaService);
    await prisma.$queryRaw`SELECT 1`;
    if ((await prisma.institution.count()) === 0) log.warn('Connected, but the database is empty. Run: pnpm db:seed (demo data) or pnpm db:bootstrap (real school).');
    else log.log('Connected and ready.');
  } catch (err) {
    const d = diagnoseDbError(err);
    log.error(d ? `${d.code}: ${d.problem}\n  Fix: ${d.fix}\n  The API keeps running and will work as soon as the database is available.` : `Database check failed: ${(err as Error).message}`);
  }
}

async function bootstrap() {
  const e = env();
  process.env.TZ = process.env.TZ || 'Asia/Karachi';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, bodyParser: false });
  configureApp(app);
  const doc = new DocumentBuilder()
    .setTitle('EduSphere API')
    .setDescription('School & College Management System REST API. Browsers sign in with POST /api/v1/auth/login and use the HTTP-only cookies plus the x-csrf-token header (value of the es_csrf cookie) on writes. API clients send "X-Token-Delivery: body" on login and then use the returned accessToken as a Bearer token.')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  // Interactive docs are on by default; set API_DOCS_ENABLED=false to hide the endpoint map on a public server.
  if (process.env.API_DOCS_ENABLED !== 'false') {
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: 'api/docs-json', swaggerOptions: { persistAuthorization: true } });
  }
  app.enableShutdownHooks();
  await app.listen(e.API_PORT, '0.0.0.0');
  Logger.log(`EduSphere API listening on ${e.API_PUBLIC_URL} (docs: ${e.API_PUBLIC_URL}/api/docs)`, 'Bootstrap');
  await reportDatabaseState(app);
}

if (require.main === module) {
  bootstrap().catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  });
}

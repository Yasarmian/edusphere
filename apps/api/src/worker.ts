import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

// The worker reuses the API's modules (and therefore the same business rules)
// but serves no HTTP. Cron jobs only run where EDUSPHERE_WORKER=1.
process.env.EDUSPHERE_WORKER = '1';
process.env.TZ = process.env.TZ || 'Asia/Karachi';

async function main() {
  const { AppModule } = await import('./app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: false });
  app.enableShutdownHooks();
  Logger.log('EduSphere worker started (message delivery, late fines, backups, reminders, retention).', 'Worker');
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});

import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { env } from '../config/env';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: env().DATABASE_URL, max: 15 }),
      log: env().NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
      transactionOptions: { maxWait: 10_000, timeout: 30_000 },
    });
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** Serializable-safe transaction helper with automatic retry on serialization failures. */
  async tx<T>(fn: (tx: Tx) => Promise<T>, opts?: { isolation?: Prisma.TransactionIsolationLevel; retries?: number }): Promise<T> {
    const retries = opts?.retries ?? 3;
    for (let i = 0; ; i++) {
      try {
        return await this.$transaction(fn, { isolationLevel: opts?.isolation ?? Prisma.TransactionIsolationLevel.ReadCommitted });
      } catch (e: unknown) {
        const code = (e as { code?: string }).code;
        if ((code === 'P2034' || code === '40001') && i < retries) continue;
        throw e;
      }
    }
  }
}

@Global()
@Module({ providers: [PrismaService], exports: [PrismaService] })
export class PrismaModule {}
